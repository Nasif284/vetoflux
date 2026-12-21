-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- It removes every upstream and every stored credential version. Afterwards delete this
-- migration's row from _prisma_migrations, or `prisma migrate deploy` will treat it as applied.
-- The agents migration reads these tables, so it must be reversed first.

-- A dropped table takes its own policies, constraints, indexes and grants with it. Credentials
-- reference upstreams, so they go first.
DROP TABLE IF EXISTS "upstream_credentials";
DROP TABLE IF EXISTS "upstreams";
