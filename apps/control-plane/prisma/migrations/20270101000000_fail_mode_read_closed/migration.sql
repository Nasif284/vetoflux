-- Read tools fail closed too: the gateway blocks every call without a verdict, so "open" was never
-- true (docs/specs/s4-policies.md §4.6). Nobody chose "open": no route can set it.
--
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.
-- If it fails, nothing has changed: run `prisma migrate resolve --rolled-back` with this migration's
-- name, then deploy again. "current transaction is aborted" hides the real error, which is in the
-- Postgres log; the usual one is a lock timeout.

-- Security: all or nothing. Prisma does not wrap this file in a transaction, and stopping halfway
-- would leave row-level security not forced.
BEGIN;

-- The table stays locked until COMMIT. Waiting longer for it would block every other query on it,
-- key revocations too.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "workspaces" ALTER COLUMN "fail_mode_read_tools" SET DEFAULT 'closed';

-- FORCE row-level security would hide every row from this UPDATE (s4_migrator has no context), so it
-- is off around it. No other session sees it off.
ALTER TABLE "workspaces" NO FORCE ROW LEVEL SECURITY;
UPDATE "workspaces" SET "fail_mode_read_tools" = 'closed' WHERE "fail_mode_read_tools" <> 'closed';
ALTER TABLE "workspaces" FORCE ROW LEVEL SECURITY;

COMMIT;
