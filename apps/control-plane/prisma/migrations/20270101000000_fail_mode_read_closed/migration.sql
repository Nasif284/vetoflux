-- Read tools fail closed too: the gateway blocks every call without a verdict, so "open" was never
-- true (docs/specs/s4-policies.md §4.6). Nobody chose "open": no route can set it.
--
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

ALTER TABLE "workspaces" ALTER COLUMN "fail_mode_read_tools" SET DEFAULT 'closed';

-- FORCE row-level security would hide every row from this UPDATE (s4_migrator has no context), so it
-- is off around it. Security: Prisma sends this file as one transaction, so it cannot stay off.
ALTER TABLE "workspaces" NO FORCE ROW LEVEL SECURITY;
UPDATE "workspaces" SET "fail_mode_read_tools" = 'closed' WHERE "fail_mode_read_tools" <> 'closed';
ALTER TABLE "workspaces" FORCE ROW LEVEL SECURITY;
