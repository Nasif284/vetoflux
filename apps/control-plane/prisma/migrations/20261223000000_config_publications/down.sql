-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- It removes the publication history. workspaces.config_version keeps its value: a gateway ignores
-- any version lower than the highest it has seen, so lowering it would stop later changes.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied.

DROP FUNCTION IF EXISTS config_request_publication(text);
DROP POLICY IF EXISTS "definer_write" ON "workspaces";

-- A dropped table takes its own policies, constraints, indexes and grants with it.
DROP TABLE IF EXISTS "config_publications";
