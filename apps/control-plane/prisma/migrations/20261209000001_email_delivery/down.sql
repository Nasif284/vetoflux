-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied.

REVOKE ALL ON "email_outbox" FROM s4_system;
DROP POLICY IF EXISTS "system_jobs" ON "outbox_events";
DROP POLICY IF EXISTS "email_delivery_update" ON "email_outbox";
DROP POLICY IF EXISTS "email_delivery" ON "email_outbox";

ALTER TABLE "email_outbox"
  DROP CONSTRAINT IF EXISTS "ck_email_outbox__attempts",
  DROP CONSTRAINT IF EXISTS "ck_email_outbox__last_error",
  DROP CONSTRAINT IF EXISTS "ck_email_outbox__payload";

-- payload_enc was NOT NULL before. Sent and failed rows had their payload cleared, and it cannot
-- come back, so they keep an empty value instead of being deleted. FORCE row-level security would
-- hide every row from this UPDATE (s4_migrator has only a read policy), so it is off around it.
ALTER TABLE "email_outbox" NO FORCE ROW LEVEL SECURITY;
UPDATE "email_outbox" SET "payload_enc" = '\x'::bytea WHERE "payload_enc" IS NULL;
ALTER TABLE "email_outbox" FORCE ROW LEVEL SECURITY;
ALTER TABLE "email_outbox" ALTER COLUMN "payload_enc" SET NOT NULL;

DROP INDEX IF EXISTS "ix_email_outbox__status__next_attempt_at";
ALTER TABLE "email_outbox" DROP COLUMN IF EXISTS "next_attempt_at";
CREATE INDEX "ix_email_outbox__status__created_at" ON "email_outbox"("status", "created_at");
