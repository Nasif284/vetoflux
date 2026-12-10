-- Lets s4_app lock its own workspace row (docs/specs/s4-workspaces.md §3.5, decided 9 Dec 2026).
--
-- Postgres refuses SELECT … FOR UPDATE without UPDATE privilege on at least one column of the
-- table. Every membership change locks the workspace row first, so two changes in one workspace
-- cannot both pass the last-owner check; without this grant that lock fails with 42501.
-- Security: one column only, and the tenant_isolation_update policy limits it to the workspace
-- in app.workspace_id. Name, status, settings and every other column stay read-only.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

GRANT UPDATE ("updated_at") ON "workspaces" TO s4_app;
