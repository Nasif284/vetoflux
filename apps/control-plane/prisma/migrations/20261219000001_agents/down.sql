-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- It removes every agent, every agent key and every grant, and the cross-module functions.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied. Reverse this migration before the upstreams one.

DROP FUNCTION IF EXISTS agents_grant_upstream_names(uuid);
DROP FUNCTION IF EXISTS upstreams_granted_agents(uuid);
DROP FUNCTION IF EXISTS upstreams_grant_count(uuid);
DROP FUNCTION IF EXISTS upstreams_lock_for_grant(uuid);

-- A dropped table takes its own policies, constraints, indexes and grants with it. Keys and
-- grants reference agents, so they go first.
DROP TABLE IF EXISTS "agent_grants";
DROP TABLE IF EXISTS "agent_keys";
DROP TABLE IF EXISTS "agents";
