-- Run once in the maintenance database postgres, with managed identity object IDs.
BEGIN;
SELECT * FROM pg_catalog.pgaadauth_create_principal_with_oid('violet_runtime', :'runtime', 'service', false, false);
SELECT * FROM pg_catalog.pgaadauth_create_principal_with_oid('violet_migrator', :'migrator', 'service', false, false);
COMMIT;
