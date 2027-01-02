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
db.searchParams.set('connect_timeout','30');
if (migrate) {
  // Check the same TLS and token path as the web pool before Prisma changes any schema.
  const {Client} = await import('pg');
  const client = new Client({
    host: db.hostname, port: Number(db.port), user: db.username, database: db.pathname.slice(1),
    password: decodeURIComponent(db.password), connectionTimeoutMillis: 30000,
    ssl: {rejectUnauthorized:true, ...(local && {ca: process.env.DATABASE_CA_CERT})},
  });
  try {
    await client.connect();
    const { rows: [row] } = await client.query("SELECT current_user, current_database(), has_schema_privilege(current_user,'public','CREATE') AS ddl");
    if (row.current_user !== db.username || row.current_database !== db.pathname.slice(1) || !row.ddl)
      throw Error('Incorrect migration role');
    console.error('Migration identity, database and TLS verified');
  } catch (error) {
    const reason = ['no pg_hba.conf entry','not allowed','authentication failed','does not exist','timeout','certificate','Incorrect migration role'].find(text => error.message.includes(text));
    console.error('Migration connection failed', error.code, error.syscall, reason ?? 'unknown');
    process.exitCode=1;
  } finally { await client.end(); }
}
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
