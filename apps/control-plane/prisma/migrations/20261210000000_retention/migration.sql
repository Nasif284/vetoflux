-- Clean-up rights for the s4_system login (docs/specs/s4-workspaces.md step 43; Q22 decided
-- 9 Dec 2026, the database guard decided 10 Dec 2026). Ages follow the retention table in
-- docs/plan/db/s4-control-plane.md.
--
-- Security: each policy repeats its table's age rule, so the login can delete, and see, only rows
-- already past their retention; a bug in the job cannot remove a live row. Column grants give it
-- only ids and the timestamps the rules read, never an address, token, IP or stored result.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

-- signup_requests: 90 days after created_at.
GRANT SELECT ("id", "created_at") ON "signup_requests" TO s4_system;
GRANT DELETE ON "signup_requests" TO s4_system;
CREATE POLICY "retention_read" ON "signup_requests"
  FOR SELECT TO s4_system
  USING ("created_at" < now() - interval '90 days');
CREATE POLICY "retention_delete" ON "signup_requests"
  FOR DELETE TO s4_system
  USING ("created_at" < now() - interval '90 days');

-- invites: 30 days after acceptance, or after expiry for one never accepted.
GRANT SELECT ("id", "accepted_at", "expires_at") ON "invites" TO s4_system;
GRANT DELETE ON "invites" TO s4_system;
CREATE POLICY "retention_read" ON "invites"
  FOR SELECT TO s4_system
  USING (
    ("accepted_at" IS NOT NULL AND "accepted_at" < now() - interval '30 days')
    OR ("accepted_at" IS NULL AND "expires_at" < now() - interval '30 days')
  );
CREATE POLICY "retention_delete" ON "invites"
  FOR DELETE TO s4_system
  USING (
    ("accepted_at" IS NOT NULL AND "accepted_at" < now() - interval '30 days')
    OR ("accepted_at" IS NULL AND "expires_at" < now() - interval '30 days')
  );

-- email_outbox: 30 days after sent, or after its last attempt fell due for a failed one (a
-- failed row has no failed_at; it was claimed after next_attempt_at). Never a queued row.
-- The worker can already read every row (email_delivery policy, step 26).
GRANT DELETE ON "email_outbox" TO s4_system;
CREATE POLICY "retention_delete" ON "email_outbox"
  FOR DELETE TO s4_system
  USING (
    ("status" = 'sent' AND "sent_at" < now() - interval '30 days')
    OR ("status" = 'failed' AND "next_attempt_at" < now() - interval '30 days')
  );

-- idempotency_keys: once expired (24 hours after creation).
GRANT SELECT ("id", "expires_at") ON "idempotency_keys" TO s4_system;
GRANT DELETE ON "idempotency_keys" TO s4_system;
CREATE POLICY "retention_read" ON "idempotency_keys"
  FOR SELECT TO s4_system
  USING ("expires_at" < now());
CREATE POLICY "retention_delete" ON "idempotency_keys"
  FOR DELETE TO s4_system
  USING ("expires_at" < now());
