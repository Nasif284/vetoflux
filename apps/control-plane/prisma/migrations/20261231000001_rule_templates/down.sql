-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Rules keep their text and only lose the check that their template exists. Afterwards delete this
-- migration's row from _prisma_migrations, or `prisma migrate deploy` will treat it as applied.

ALTER TABLE IF EXISTS "policy_rules" DROP CONSTRAINT IF EXISTS "fk_policy_rules__template_id";
DROP TABLE IF EXISTS "rule_templates";
