-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

DROP FUNCTION IF EXISTS workspaces_count_created_by(uuid);
DROP POLICY IF EXISTS "definer_lookup" ON "workspaces";
