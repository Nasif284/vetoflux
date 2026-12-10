-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

-- Rows already holding a new category take the nearest old one, so the old check can come back:
-- link_off_origin was a retryable failure, row_invalid a row that could not be read. FORCE
-- row-level security would hide every row from this UPDATE (s4_migrator has only a read policy),
-- so it is off around it.
ALTER TABLE "email_outbox" NO FORCE ROW LEVEL SECURITY;
UPDATE "email_outbox" SET "last_error" = 'provider_unavailable' WHERE "last_error" = 'link_off_origin';
UPDATE "email_outbox" SET "last_error" = 'payload_unreadable' WHERE "last_error" = 'row_invalid';
ALTER TABLE "email_outbox" FORCE ROW LEVEL SECURITY;

ALTER TABLE "email_outbox"
  DROP CONSTRAINT "ck_email_outbox__last_error",
  ADD CONSTRAINT "ck_email_outbox__last_error"
    CHECK ("last_error" IN (
      'provider_rejected', 'provider_unavailable', 'timeout', 'payload_unreadable', 'link_expired'
    ));
