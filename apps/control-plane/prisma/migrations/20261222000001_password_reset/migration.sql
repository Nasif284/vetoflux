-- Password reset hardening for user_action_tokens and account emails. Hand-written only: the
-- Prisma schema does not change. No rows exist yet, so no data is touched.

-- Column grants: the database sets created_at, and the only change after insert is used_at.
REVOKE INSERT, UPDATE ON "user_action_tokens" FROM s4_app;
GRANT INSERT ("id", "user_id", "purpose", "token_hash", "expires_at", "requested_ip")
  ON "user_action_tokens" TO s4_app;
GRANT UPDATE ("used_at") ON "user_action_tokens" TO s4_app;

-- Security: a bug cannot issue a longer-lived link or one used before it existed. created_at is
-- the database's clock and expires_at and used_at the application's, hence one minute of slack.
ALTER TABLE "user_action_tokens"
  ADD CONSTRAINT "ck_user_action_tokens__expires_at"
    CHECK ("expires_at" > "created_at" AND "expires_at" < "created_at" + interval '31 minutes'),
  ADD CONSTRAINT "ck_user_action_tokens__used_at"
    CHECK ("used_at" IS NULL OR "used_at" > "created_at" - interval '1 minute');

-- The FOR ALL policy becomes one per command, so UPDATE can only turn unused into used.
DROP POLICY "own_identity" ON "user_action_tokens";

CREATE POLICY "own_identity" ON "user_action_tokens"
  FOR SELECT TO s4_app
  USING ("user_id" = NULLIF(current_setting('app.user_id', true), '')::uuid);

CREATE POLICY "own_identity_insert" ON "user_action_tokens"
  FOR INSERT TO s4_app
  WITH CHECK ("user_id" = NULLIF(current_setting('app.user_id', true), '')::uuid);

-- Security: a used link is never reopened. SELECT … FOR UPDATE applies this USING too, so a
-- locked read finds only unused tokens and a second use of the link finds nothing.
CREATE POLICY "own_action_token_use" ON "user_action_tokens"
  FOR UPDATE TO s4_app
  USING (
    "used_at" IS NULL
    AND "user_id" = NULLIF(current_setting('app.user_id', true), '')::uuid
  )
  WITH CHECK (
    "used_at" IS NOT NULL
    AND "user_id" = NULLIF(current_setting('app.user_id', true), '')::uuid
  );

-- Security: password_reset is the only account email, so no other template can reach this path.
DROP POLICY "account_email_insert" ON "email_outbox";
CREATE POLICY "account_email_insert" ON "email_outbox"
  FOR INSERT TO s4_app
  WITH CHECK (
    "workspace_id" IS NULL
    AND "template" = 'password_reset'
    AND "to_email" = (
      SELECT u."email" FROM "users" AS u
      WHERE u."id" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );
