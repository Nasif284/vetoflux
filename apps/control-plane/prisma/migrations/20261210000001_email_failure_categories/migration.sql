-- Two more email_outbox.last_error categories, from the s4-workspaces review (10 Dec 2026):
--   link_off_origin: the payload decrypted, but its link is not on the worker's DASHBOARD_ORIGIN.
--     A config fault, so the row stays queued with backoff instead of failing at once.
--   row_invalid: the row breaks a domain rule and cannot be loaded. The worker fails it, so it
--     no longer blocks every email behind it.
-- Still category codes only, never a provider's text, which can quote the recipient's address.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

ALTER TABLE "email_outbox"
  DROP CONSTRAINT "ck_email_outbox__last_error",
  ADD CONSTRAINT "ck_email_outbox__last_error"
    CHECK ("last_error" IN (
      'provider_rejected', 'provider_unavailable', 'timeout', 'payload_unreadable', 'link_expired',
      'link_off_origin', 'row_invalid'
    ));
