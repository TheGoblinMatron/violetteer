#!/bin/sh
# Bind the managed PostgreSQL CA for both Prisma CLI and the API.
set -eu
: "${DATABASE_URL:?missing managed database URL}"
: "${DATABASE_CA_CERT:?missing managed database CA}"
cert=$(mktemp /tmp/violet-ca.XXXXXX)
printf '%s\n' "$DATABASE_CA_CERT" > "$cert"
DATABASE_URL=$(node -e '
  const db = new URL(process.env.DATABASE_URL);
  db.searchParams.set("sslmode", "require");
  db.searchParams.set("sslaccept", "strict");
  // Prisma migrations use the schema engine. PrismaPg uses node-postgres.
  if (process.argv[2] === "node") {
    db.searchParams.set("sslmode", "verify-full");
    db.searchParams.set("sslrootcert", process.argv[1]);
  } else {
    db.searchParams.set("sslcert", process.argv[1]);
  }
  db.searchParams.set("connection_limit", "5");
  console.log(db.href);
' "$cert" "$1")
export DATABASE_URL
unset DATABASE_CA_CERT
exec "$@"
