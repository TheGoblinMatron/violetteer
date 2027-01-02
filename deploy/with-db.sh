#!/bin/sh
set -eu
case "${1:-}" in
  migrate|serve) ;;
  *) exit 2 ;;
esac
cert=/etc/ssl/certs/ca-certificates.crt
if [ -n "${DATABASE_CA_CERT:-}" ]; then
  cert=$(mktemp /tmp/violet-ca.XXXXXX)
  printf '%s\n' "$DATABASE_CA_CERT" > "$cert"
fi
DATABASE_URL=$(node --input-type=module - "$1" "$cert" <<'JS'
import {identityToken,postgresResource} from './server/lib/identity.ts';
const db=new URL(process.env.DATABASE_URL);
const migrate=process.argv[2]==='migrate';
const local=db.hostname==='127.0.0.1';
const stage=process.env.DEPLOY_ENV;
if (!['staging','production'].includes(stage) || db.pathname!=='/violetteer_'+stage ||
    db.protocol!=='postgresql:' || db.port!=='5432' || db.search || db.hash ||
    db.username!==(migrate?'violet_migrator':'violet_runtime') ||
    (!local && (!/^violet-[a-z0-9]+\.postgres\.database\.azure\.com$/.test(db.hostname) ||
      db.password || !process.env.MANAGED_IDENTITY_CLIENT_ID || process.env.DATABASE_CA_CERT))) {
  throw Error('Unexpected database target or role');
}
if (migrate && !local) db.password=encodeURIComponent(await identityToken(postgresResource,process.env.MANAGED_IDENTITY_CLIENT_ID));
db.searchParams.set('sslmode',migrate?'require':'verify-full');
db.searchParams.set('sslaccept','strict');
db.searchParams.set(migrate?'sslcert':'sslrootcert',process.argv[3]);
db.searchParams.set('connection_limit','5');
console.log(db.href);
JS
)
export DATABASE_URL
unset DATABASE_CA_CERT
if [ "$1" = migrate ]; then
  ./node_modules/.bin/prisma migrate deploy
  exec ./node_modules/.bin/prisma db execute --file deploy/grants.sql
fi
exec node server/index.ts
