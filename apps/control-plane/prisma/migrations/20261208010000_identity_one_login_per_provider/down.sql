-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it. Removes no data.
-- Afterwards delete this migration's row from _prisma_migrations.

DROP INDEX IF EXISTS "uq_user_external_logins__user_id__provider";

CREATE INDEX IF NOT EXISTS "ix_user_external_logins__user_id"
  ON "user_external_logins"("user_id");
