-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

REVOKE UPDATE ("updated_at") ON "workspaces" FROM s4_app;
