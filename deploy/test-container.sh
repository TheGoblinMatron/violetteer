#!/bin/sh
# Build and exercise the production image with an isolated, throwaway DB.
# Nothing is published to a registry or exposed on the host network.
set -eu
cd "$(dirname "$0")/.."
image=$(docker build --quiet .)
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
  "$image" node /tmp/check-package.ts server shared prisma deploy
db=$(docker run -d --network none -e POSTGRES_PASSWORD=testing \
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
# Use the same CA binding and strict verification as App Platform.
DATABASE_CA_CERT=$(docker exec "$db" cat /tmp/ca.crt)
export DATABASE_CA_CERT
export DATABASE_URL='postgresql://postgres:testing@127.0.0.1:5432/postgres'
docker run --rm --network "container:$db" -e DATABASE_URL -e DATABASE_CA_CERT "$image" sh deploy/with-db.sh npm run db:deploy
api=$(docker run -d --network "container:$db" -e DATABASE_URL -e DATABASE_CA_CERT \
  -e FRONTEND_URL=https://preview.example.com -e CF_ACCESS_AUD=test \
  -e CF_ACCESS_ISSUER=https://example.cloudflareaccess.com \
  -e BETTER_AUTH_SECRET=local-disposable-test-secret-123456789 \
  -e R2_ACCOUNT_ID=1234567890abcdef1234567890abcdef -e R2_BUCKET=preview \
  -e DISABLE_UPLOADS=true -e RESEND_API_KEY=test "$image")
docker exec "$api" node --input-type=module -e '
  const base = "http://127.0.0.1:8080";
  for (let i = 0; i < 30; i++) {
    const ready = await fetch(base + "/healthz").catch(() => null);
    if (ready?.ok) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  for (const [path, status] of [["/healthz",200],["/api/plants",403],["/api/media/avatars/test.webp",403]]) {
    if ((await fetch(base + path)).status !== status) throw Error(path);
  }
' || { docker logs "$api"; exit 1; }
echo 'Container migrations, readiness and direct-origin denial passed.'
