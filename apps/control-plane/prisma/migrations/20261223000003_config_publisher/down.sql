-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Stop the config publisher first: without these rights it can publish nothing, so a revoked key
-- would keep its entry in Redis. No data is lost. The login itself stays.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied.

DROP FUNCTION IF EXISTS config_request_publication_for(uuid, text);

-- Revoking a table privilege also revokes it from every column.
REVOKE ALL ON "workspaces", "agents", "agent_keys", "agent_grants", "upstreams",
  "upstream_credentials", "tools", "tool_fingerprints", "config_publications" FROM s4_publisher;

DROP POLICY IF EXISTS "config_publisher_queue_finish" ON "config_publications";
DROP POLICY IF EXISTS "config_publisher_queue" ON "config_publications";
DROP POLICY IF EXISTS "config_publisher_read" ON "tool_fingerprints";
DROP POLICY IF EXISTS "config_publisher_read" ON "tools";
DROP POLICY IF EXISTS "config_publisher_read" ON "upstream_credentials";
DROP POLICY IF EXISTS "config_publisher_read" ON "upstreams";
DROP POLICY IF EXISTS "config_publisher_read" ON "agent_grants";
DROP POLICY IF EXISTS "config_publisher_read" ON "agent_keys";
DROP POLICY IF EXISTS "config_publisher_read" ON "agents";
DROP POLICY IF EXISTS "config_publisher_read" ON "workspaces";
