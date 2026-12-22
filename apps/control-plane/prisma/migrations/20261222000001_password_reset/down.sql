-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

DROP POLICY "account_email_insert" ON "email_outbox";
CREATE POLICY "account_email_insert" ON "email_outbox"
  FOR INSERT TO s4_app
  WITH CHECK (
    "workspace_id" IS NULL
    AND "to_email" = (
      SELECT u."email" FROM "users" AS u
      WHERE u."id" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

DROP POLICY "own_action_token_use" ON "user_action_tokens";
DROP POLICY "own_identity_insert" ON "user_action_tokens";
DROP POLICY "own_identity" ON "user_action_tokens";
CREATE POLICY "own_identity" ON "user_action_tokens"
  FOR ALL TO s4_app
  USING ("user_id" = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK ("user_id" = NULLIF(current_setting('app.user_id', true), '')::uuid);

ALTER TABLE "user_action_tokens"
  DROP CONSTRAINT "ck_user_action_tokens__used_at",
  DROP CONSTRAINT "ck_user_action_tokens__expires_at";

REVOKE INSERT, UPDATE ON "user_action_tokens" FROM s4_app;
GRANT INSERT, UPDATE ON "user_action_tokens" TO s4_app;
