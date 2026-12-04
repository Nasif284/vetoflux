#!/bin/sh
# S4 control plane database logins, local development only (spec s4-sign-in Q15).
# Runs once, after 01-databases.sql, when the local Postgres data volume is empty.
# Migrations never create logins; production logins come from infrastructure code.
#
# - s4_migrator owns vf_control and runs `prisma migrate`. It owns every table, so the running
#   service must never use it: a table owner can turn row-level security off.
#   CREATEDB lets `prisma migrate dev` make its temporary shadow database.
# - s4_app is the login the running service uses. It may only connect to vf_control, owns
#   nothing and has no BYPASSRLS; the first migration grants it what it needs.
#
# Passwords come from .env through docker-compose.yml. psql receives them as variables (-v),
# and :'name' quotes each one as an SQL string literal, so no character in a password can
# change the SQL.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v migrator_password="$S4_MIGRATOR_PASSWORD" \
  -v app_password="$S4_APP_PASSWORD" <<'SQL'
CREATE ROLE s4_migrator LOGIN CREATEDB PASSWORD :'migrator_password';
CREATE ROLE s4_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_password';

-- The database owner also owns its public schema (Postgres 15+), so s4_migrator can create
-- the citext extension and the tables there.
ALTER DATABASE vf_control OWNER TO s4_migrator;
GRANT CONNECT ON DATABASE vf_control TO s4_app;
SQL
