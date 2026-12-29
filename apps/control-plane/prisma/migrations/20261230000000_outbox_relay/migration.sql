-- The outbox relay to Kafka: a commit-ordered position for every event, the rights of the relay's
-- own login s4_relay, and the clean-up of sent events (docs/specs/s4-outbox-relay.md §3.2, §3.6).
--
-- Runs as s4_migrator. The login must exist first: docker/postgres/init creates it on an empty
-- volume, testkit in tests, Terraform in AWS. Reversible with down.sql beside this file, run by
-- hand.

-- seq: the order the relay sends in. created_at cannot give it: it is the time a transaction
-- started, and one that started first can commit second. The sequence keeps the default CACHE 1,
-- so sessions never hold back numbers.
CREATE SEQUENCE "outbox_events_seq" AS bigint;
ALTER TABLE "outbox_events" ADD COLUMN "seq" bigint;

-- Old rows get the best order still known. FORCE row-level security would hide every row from this
-- UPDATE (s4_migrator has no policy on the table), so it is off around it.
ALTER TABLE "outbox_events" NO FORCE ROW LEVEL SECURITY;
UPDATE "outbox_events" AS e
SET "seq" = o."position"
FROM (
  SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS "position"
  FROM "outbox_events"
) AS o
WHERE e."id" = o."id";
-- New events continue after the old ones; on an empty table the sequence starts at 1.
SELECT setval('outbox_events_seq', max("seq")) FROM "outbox_events" HAVING max("seq") IS NOT NULL;
ALTER TABLE "outbox_events" FORCE ROW LEVEL SECURITY;

ALTER TABLE "outbox_events" ALTER COLUMN "seq" SET NOT NULL;

-- Security: the lock is held until commit, so within a workspace a higher seq always committed
-- later, and the relay can never send "added again" before "removed". nextval must come after the
-- lock; a column DEFAULT would run before this trigger. SECURITY DEFINER, so s4_app needs no right
-- on the sequence and cannot choose a position. search_path is pinned with pg_temp last and every
-- name is schema-qualified. lock_timeout: any login can take this advisory lock, and a held one must
-- not block key revocations for ever.
CREATE FUNCTION outbox_events_assign_seq()
  RETURNS trigger
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
  SET lock_timeout = '2s'
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('outbox-write:' || NEW.workspace_id::text, 0));
  NEW.seq := pg_catalog.nextval('public.outbox_events_seq');
  RETURN NEW;
END;
$$;

-- Postgres lets every role (PUBLIC) execute a new function. The trigger needs no such right.
REVOKE ALL ON FUNCTION outbox_events_assign_seq() FROM PUBLIC;

CREATE TRIGGER "outbox_events_assign_seq"
  BEFORE INSERT ON "outbox_events"
  FOR EACH ROW EXECUTE FUNCTION outbox_events_assign_seq();

-- last_error is a category code, never the text of a Kafka error, which can quote the message.
ALTER TABLE "outbox_events"
  ADD CONSTRAINT "ck_outbox_events__last_error"
    CHECK ("last_error" IN (
      'kafka_unavailable', 'kafka_timeout', 'not_authorized', 'broker_not_local',
      'topic_not_authorized', 'topic_missing',
      'message_too_large', 'kafka_rejected', 'unknown_topic', 'payload_unreadable'
    ));

-- A row the relay cannot read or send would stop its stream, so it is refused when it is written.
-- The id pattern is the one of the WorkspaceId value object.
ALTER TABLE "outbox_events"
  ADD CONSTRAINT "ck_outbox_events__schema_version" CHECK ("schema_version" > 0),
  ADD CONSTRAINT "ck_outbox_events__payload" CHECK (octet_length("payload") <= 1000000),
  ADD CONSTRAINT "ck_outbox_events__workspace_id" CHECK (
    "workspace_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  );

-- The relay's claim and load. The created_at index stays, for the age of the oldest unsent event.
CREATE INDEX "ix_outbox_events__workspace_id__topic__seq__unpublished"
  ON "outbox_events" ("workspace_id", "topic", "seq") WHERE "published_at" IS NULL;

-- system_jobs allowed s4_system every command on every row: with the DELETE grant below it could
-- have removed events nobody received. One policy per command replaces it.
DROP POLICY "system_jobs" ON "outbox_events";

-- outbox_relay_read, outbox_relay_stamp: the relay works across workspaces and sets no app.*
-- context. Security: an event already sent never changes again, and a stamp cannot lie in the past,
-- or the 7-day clean-up could be made to delete an event nobody received. The relay sees no sent
-- event; the new row must pass the read policy too, so both say the same.
CREATE POLICY "outbox_relay_read" ON "outbox_events"
  FOR SELECT TO s4_relay
  USING ("published_at" IS NULL OR "published_at" >= now());
CREATE POLICY "outbox_relay_stamp" ON "outbox_events"
  FOR UPDATE TO s4_relay
  USING ("published_at" IS NULL)
  WITH CHECK ("published_at" IS NULL OR "published_at" >= now());

-- Security: the relay can stamp an event, but never change what it says, whom it is about or its
-- position, and never add or remove one. s4_relay has no right on any other table.
GRANT SELECT (
  "id", "workspace_id", "topic", "event_type", "schema_version", "payload", "created_at",
  "published_at", "attempts", "seq"
) ON "outbox_events" TO s4_relay;
GRANT UPDATE ("published_at", "attempts", "last_error") ON "outbox_events" TO s4_relay;

-- retention: 7 days after published_at. Security: an unsent event can never be deleted, because
-- the comparison is not true for NULL.
CREATE POLICY "retention_read" ON "outbox_events"
  FOR SELECT TO s4_system
  USING ("published_at" < now() - interval '7 days');
CREATE POLICY "retention_delete" ON "outbox_events"
  FOR DELETE TO s4_system
  USING ("published_at" < now() - interval '7 days');
GRANT SELECT ("id", "published_at") ON "outbox_events" TO s4_system;
GRANT DELETE ON "outbox_events" TO s4_system;
