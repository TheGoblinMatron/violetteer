-- Only the migrator owns the schema objects. Never expose the migration ledger.
BEGIN;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO violet_runtime;
REVOKE ALL ON TABLE public._prisma_migrations FROM violet_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO violet_runtime;
COMMIT;
