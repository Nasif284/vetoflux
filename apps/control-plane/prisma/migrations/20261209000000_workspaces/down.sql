-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- It removes every workspace, membership, invite, idempotency key and unsent event, and every
-- queued invite email. Afterwards delete this migration's row from _prisma_migrations, or
-- `prisma migrate deploy` will treat it as applied.

DROP FUNCTION IF EXISTS workspaces_member_profiles(uuid);
DROP FUNCTION IF EXISTS workspaces_invite_emails_since(uuid, timestamptz);

-- email_outbox belongs to the identity migration: take back only what this one added. Invite
-- emails go first, because their workspaces go below. FORCE row-level security would hide every
-- row from this DELETE (s4_migrator has no delete policy), so it is off around it.
ALTER TABLE "email_outbox" NO FORCE ROW LEVEL SECURITY;
DELETE FROM "email_outbox" WHERE "workspace_id" IS NOT NULL;
ALTER TABLE "email_outbox" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "invite_email_insert" ON "email_outbox";
DROP POLICY IF EXISTS "definer_lookup" ON "email_outbox";
ALTER TABLE "email_outbox" DROP CONSTRAINT IF EXISTS "fk_email_outbox__workspace_id";
DROP INDEX IF EXISTS "ix_email_outbox__workspace_id";

-- A dropped table takes its own policies, constraints, indexes and grants with it, but not a
-- policy on another table that reads it. memberships and workspaces read each other in their
-- policies, so that loop is cut first; then each table goes before the ones its policies read.
DROP POLICY IF EXISTS "member_workspaces" ON "workspaces";
DROP TABLE IF EXISTS "outbox_events";
DROP TABLE IF EXISTS "idempotency_keys";
DROP TABLE IF EXISTS "memberships";
DROP TABLE IF EXISTS "invites";
DROP TABLE IF EXISTS "workspaces";
