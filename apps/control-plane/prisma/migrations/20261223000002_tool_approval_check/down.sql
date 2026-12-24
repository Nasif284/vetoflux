-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- No data is lost, but afterwards only the use cases check that an approved fingerprint was really
-- approved. Then delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

DROP TRIGGER IF EXISTS "ctr_tools__approved_fingerprint_is_approved" ON "tools";
DROP FUNCTION IF EXISTS tools_check_approved_fingerprint();
