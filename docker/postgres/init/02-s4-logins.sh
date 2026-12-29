#!/bin/sh
# Local dev only: creates the S4 logins with the same rights testkit gives them
# (docs/specs/testkit-postgres.md §4.4; s4-foundation F11). In AWS, Terraform creates them.
# Security: no SUPERUSER, no BYPASSRLS; only the migrator may create (and so own) tables.
set -eu
: "${S4_MIGRATOR_PASSWORD:?set S4_MIGRATOR_PASSWORD in .env}"
: "${S4_APP_PASSWORD:?set S4_APP_PASSWORD in .env}"
: "${S4_SYSTEM_PASSWORD:?set S4_SYSTEM_PASSWORD in .env}"
: "${S4_PUBLISHER_PASSWORD:?set S4_PUBLISHER_PASSWORD in .env}"
: "${S4_RELAY_PASSWORD:?set S4_RELAY_PASSWORD in .env}"

# Passwords travel as psql variables and are quoted by Postgres format(%L), never by the shell.
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname vf_control \
  -v migrator_password="$S4_MIGRATOR_PASSWORD" -v app_password="$S4_APP_PASSWORD" \
  -v system_password="$S4_SYSTEM_PASSWORD" -v publisher_password="$S4_PUBLISHER_PASSWORD" \
  -v relay_password="$S4_RELAY_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE s4_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'migrator_password') \gexec
SELECT format('CREATE ROLE s4_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'app_password') \gexec
-- The email worker and the clean-up jobs; its rights come from migrations.
SELECT format('CREATE ROLE s4_system LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'system_password') \gexec
-- The config publisher; a separate login, so the email worker never reads key hashes or credentials.
SELECT format('CREATE ROLE s4_publisher LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'publisher_password') \gexec
-- The outbox relay; a separate login, so it reaches outbox_events and nothing else.
SELECT format('CREATE ROLE s4_relay LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'relay_password') \gexec
GRANT CONNECT ON DATABASE vf_control TO s4_migrator, s4_app, s4_system, s4_publisher, s4_relay;
GRANT CREATE ON SCHEMA public TO s4_migrator;
SQL
