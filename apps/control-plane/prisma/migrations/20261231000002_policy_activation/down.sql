-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Stop the API and the config publisher first: publishing calls the function, and the publisher
-- reads the version. No data is lost: active versions stay recorded, without the check that they
-- exist. Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

REVOKE SELECT ("id", "workspace_id", "compiled_bundle", "bundle_hash")
  ON "policy_versions" FROM s4_publisher;
DROP POLICY IF EXISTS "config_publisher_read" ON "policy_versions";
DROP FUNCTION IF EXISTS policies_activate_version(uuid);
DROP POLICY IF EXISTS "definer_lookup" ON "policy_versions";
ALTER TABLE "workspaces" DROP CONSTRAINT IF EXISTS "fk_workspaces__id__active_policy_version_id";
ALTER TABLE "config_publications"
  DROP CONSTRAINT IF EXISTS "fk_config_publications__workspace_id__policy_version_id";
DROP INDEX IF EXISTS "ix_config_publications__workspace_id__policy_version_id";
