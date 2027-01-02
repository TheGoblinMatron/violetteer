-- Run once as the designated Entra administrator in the new application DB.
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO violet_runtime, violet_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO violet_runtime;
GRANT USAGE, CREATE ON SCHEMA public TO violet_migrator;
