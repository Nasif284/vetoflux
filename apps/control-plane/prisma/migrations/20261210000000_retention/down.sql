-- Reverses migration.sql. Run by hand as s4_migrator.
DROP POLICY IF EXISTS "retention_delete" ON "idempotency_keys";
DROP POLICY IF EXISTS "retention_read" ON "idempotency_keys";
REVOKE DELETE ON "idempotency_keys" FROM s4_system;
REVOKE SELECT ("id", "expires_at") ON "idempotency_keys" FROM s4_system;

DROP POLICY IF EXISTS "retention_delete" ON "email_outbox";
REVOKE DELETE ON "email_outbox" FROM s4_system;

DROP POLICY IF EXISTS "retention_delete" ON "invites";
DROP POLICY IF EXISTS "retention_read" ON "invites";
REVOKE DELETE ON "invites" FROM s4_system;
REVOKE SELECT ("id", "accepted_at", "expires_at") ON "invites" FROM s4_system;

DROP POLICY IF EXISTS "retention_delete" ON "signup_requests";
DROP POLICY IF EXISTS "retention_read" ON "signup_requests";
REVOKE DELETE ON "signup_requests" FROM s4_system;
REVOKE SELECT ("id", "created_at") ON "signup_requests" FROM s4_system;
