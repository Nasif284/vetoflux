-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- It removes every tool, every recorded definition and every review: after migrating again and
-- syncing, each tool is held until a person reviews it. Afterwards delete this migration's row from
-- _prisma_migrations, or `prisma migrate deploy` will treat it as applied.

DROP FUNCTION IF EXISTS upstreams_tool_names_missing(uuid, text[]);
DROP FUNCTION IF EXISTS upstreams_sealed_credential(uuid);
DROP POLICY IF EXISTS "definer_lookup" ON "upstream_credentials";
DROP POLICY IF EXISTS "definer_lookup" ON "upstreams";

-- The tables reference each other, so tools gives up its two foreign keys first. A dropped table
-- takes its own policies, constraints, indexes and grants with it.
ALTER TABLE IF EXISTS "tools"
  DROP CONSTRAINT IF EXISTS "fk_tools__id__current_fingerprint_id",
  DROP CONSTRAINT IF EXISTS "fk_tools__id__approved_fingerprint_id";
DROP TABLE IF EXISTS "tool_fingerprints";
DROP TABLE IF EXISTS "tools";
