-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Security: only the default goes back. Existing workspaces stay closed, the safe value.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied.

ALTER TABLE "workspaces" ALTER COLUMN "fail_mode_read_tools" SET DEFAULT 'open';
