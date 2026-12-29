-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Stop the outbox relay first: without these rights it can send nothing. No event is lost, but the
-- order kept in seq is. The login itself stays.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied.

-- Security: all or nothing. A half-done undo could give s4_system every row while it can still delete.
BEGIN;

-- Revoking a table privilege also revokes it from every column.
REVOKE ALL ON "outbox_events" FROM s4_system;
REVOKE ALL ON "outbox_events" FROM s4_relay;

DROP POLICY IF EXISTS "retention_delete" ON "outbox_events";
DROP POLICY IF EXISTS "retention_read" ON "outbox_events";
DROP POLICY IF EXISTS "outbox_relay_stamp" ON "outbox_events";
DROP POLICY IF EXISTS "outbox_relay_read" ON "outbox_events";

DROP INDEX IF EXISTS "ix_outbox_events__workspace_id__topic__seq__unpublished";
ALTER TABLE "outbox_events"
  DROP CONSTRAINT IF EXISTS "ck_outbox_events__last_error",
  DROP CONSTRAINT IF EXISTS "ck_outbox_events__schema_version",
  DROP CONSTRAINT IF EXISTS "ck_outbox_events__payload",
  DROP CONSTRAINT IF EXISTS "ck_outbox_events__workspace_id";
DROP TRIGGER IF EXISTS "outbox_events_assign_seq" ON "outbox_events";
DROP FUNCTION IF EXISTS outbox_events_assign_seq();
ALTER TABLE "outbox_events" DROP COLUMN IF EXISTS "seq";
DROP SEQUENCE IF EXISTS "outbox_events_seq";

CREATE POLICY "system_jobs" ON "outbox_events"
  FOR ALL TO s4_system
  USING (true)
  WITH CHECK (true);

COMMIT;
