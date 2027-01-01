-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- It removes every policy, with its whole history. Reverse the rule_templates migration first.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied.

-- A dropped table takes its own triggers, policies, constraints, indexes and grants with it.
DROP TABLE IF EXISTS "policy_rules";
DROP TABLE IF EXISTS "policy_versions";
DROP FUNCTION IF EXISTS policy_rules_freeze();
DROP FUNCTION IF EXISTS policy_versions_freeze();
