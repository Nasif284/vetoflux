-- One external login per provider for each user (docs/specs/s4-sign-in.md §2.3; decided
-- 8 Dec 2026). The unique index replaces the plain user_id index: user_id is its first column,
-- so lookups by user still use it. Runs as s4_migrator, which owns the table.
-- Reversible with down.sql beside this file, run by hand; Prisma does not run it.

DROP INDEX "ix_user_external_logins__user_id";

CREATE UNIQUE INDEX "uq_user_external_logins__user_id__provider"
  ON "user_external_logins"("user_id", "provider");
