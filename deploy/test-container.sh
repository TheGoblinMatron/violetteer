#!/bin/sh
# Build and exercise the production image with an isolated, throwaway DB.
# Nothing is published to a registry or exposed on the host network.
set -eu
cd "$(dirname "$0")/.."
image=${1:-$(docker build --quiet .)}
db=
api=
cleanup() {
  if [ -n "$api" ]; then docker rm -fv "$api" >/dev/null; fi
  if [ -n "$db" ]; then docker rm -fv "$db" >/dev/null; fi
}
trap cleanup EXIT
# Check the actual packaged application files without copying the checker into the image.
docker run --rm --network none \
  --mount "type=bind,src=$PWD/scripts/check-package.ts,dst=/tmp/check-package.ts,readonly" \
  "$image" node /tmp/check-package.ts server shared prisma deploy dist
db=$(docker run -d --network none -e POSTGRES_PASSWORD=testing -e POSTGRES_DB=violetteer_staging \
  --mount "type=bind,src=$PWD/deploy/test-pg-cert.sh,dst=/test-pg-cert.sh,readonly" \
  postgres:16-bookworm bash -ec '
    cd /tmp
    sh /test-pg-cert.sh
    chown postgres:postgres /tmp/test.key
    cd /
    exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/test.crt -c ssl_key_file=/tmp/test.key
  ')
attempt=0
until docker exec "$db" pg_isready -q -h 127.0.0.1 -U postgres; do
  attempt=$((attempt + 1))
  if [ "$attempt" -gt 45 ]; then docker logs "$db"; exit 1; fi
  sleep 1
done
# Use the same CA binding and strict verification as Azure.
DATABASE_CA_CERT=$(docker exec "$db" cat /tmp/ca.crt)
export DATABASE_CA_CERT
docker exec "$db" psql -U postgres -d violetteer_staging -v ON_ERROR_STOP=1 -c "
  CREATE ROLE violet_runtime LOGIN PASSWORD 'runtime';
  CREATE ROLE violet_migrator LOGIN PASSWORD 'migration';"
docker exec -i "$db" psql -U postgres -d violetteer_staging -v ON_ERROR_STOP=1 < deploy/azure/roles.sql
export DEPLOY_ENV=staging
migrate() {
  docker run --rm --network "container:$db" -e DEPLOY_ENV -e DATABASE_URL -e DATABASE_CA_CERT "$image" sh deploy/with-db.sh migrate
}
export DATABASE_URL='postgresql://violet_migrator:migration@127.0.0.1:5432/violetteer_staging'
# Exercise the real worker and migration chain, mocking only identity and Blob transport.
runner() {
  docker run --rm --network "container:$db" -e DEPLOY_ENV -e DATABASE_URL -e DATABASE_CA_CERT \
    -e AZURE_STORAGE_ACCOUNT=violetfixture -e IDENTITY_ENDPOINT=http://localhost/identity \
    -e MANAGED_IDENTITY_CLIENT_ID=fixture -e RELEASE_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
    -e EXPECTED_RESULT="$1" --mount "type=bind,src=$PWD/deploy/test-runner.mjs,dst=/tmp/test-runner.mjs,readonly" \
    "$image" node --import /tmp/test-runner.mjs deploy/migrate.mjs aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa staging aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
}
runner succeeded
runner succeeded
export DATABASE_URL='postgresql://violet_runtime:runtime@127.0.0.1:5432/violetteer_staging'
runner failed
if migrate >/dev/null 2>&1; then exit 1; fi
runtime() {
  docker exec "$db" psql -U violet_runtime -d violetteer_staging -v ON_ERROR_STOP=1 -c "$1"
}
runtime 'BEGIN; UPDATE "SyncRevision" SET revision=gen_random_uuid(); ROLLBACK;'
for sql in 'CREATE TABLE forbidden(id int)' 'DELETE FROM _prisma_migrations' 'ALTER TABLE "SyncRevision" ADD COLUMN forbidden int' 'SET ROLE violet_migrator'; do
  if runtime "$sql" >/dev/null 2>&1; then echo "Unexpected permission: $sql"; exit 1; fi
done
api=$(docker run -d -e DEPLOY_ENV --network "container:$db" -e DATABASE_URL -e DATABASE_CA_CERT \
  -e FRONTEND_URL=https://preview.example.com -e AZURE_STORAGE_ACCOUNT=fixture \
  -e AZURE_TENANT_ID=00000000-0000-0000-0000-000000000001 \
  -e AZURE_CLIENT_ID=00000000-0000-0000-0000-000000000002 \
  -e AZURE_TESTER_IDS=00000000-0000-0000-0000-000000000003 \
  -e IDENTITY_ENDPOINT=http://localhost -e IDENTITY_HEADER=test \
  -e BETTER_AUTH_SECRET=local-disposable-test-secret-123456789 \
  -e DISABLE_UPLOADS=true -e RESEND_API_KEY=test "$image")
docker exec "$api" node --input-type=module -e '
  const base = "http://127.0.0.1:8080";
  for (let i = 0; i < 30; i++) {
    const ready = await fetch(base + "/healthz").catch(() => null);
    if (ready?.ok) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  for (const [path, status] of [["/healthz",200],["/",403],["/sw.js",403],["/api/plants",403],["/api/media/avatars/test.webp",403]]) {
    if ((await fetch(base + path)).status !== status) throw Error(path);
  }
' || { docker logs "$api"; exit 1; }
echo 'Container migrations, readiness and direct-origin denial passed.'
