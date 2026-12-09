-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- It removes every account, session and pending sign-up. citext stays: the superuser created it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

DROP FUNCTION IF EXISTS identity_user_id_by_email(citext);
DROP FUNCTION IF EXISTS identity_user_id_by_refresh_token_hash(bytea);
DROP FUNCTION IF EXISTS identity_user_id_by_action_token_hash(bytea);
DROP FUNCTION IF EXISTS identity_user_id_by_external_login(text, text);
DROP FUNCTION IF EXISTS identity_count_signup_requests(citext, timestamptz);

-- A dropped table takes its policies, constraints, indexes and grants with it.
DROP TABLE IF EXISTS "signup_requests";
DROP TABLE IF EXISTS "email_outbox";
DROP TABLE IF EXISTS "user_action_tokens";
DROP TABLE IF EXISTS "refresh_tokens";
DROP TABLE IF EXISTS "user_external_logins";
DROP TABLE IF EXISTS "users";
