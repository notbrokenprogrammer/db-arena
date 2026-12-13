-- This role may create the short-lived schemas used by the lab.
CREATE ROLE lab_runner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT, CREATE ON DATABASE db_arena TO lab_runner;
