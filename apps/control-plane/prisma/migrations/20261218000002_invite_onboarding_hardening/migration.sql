-- Hardening after the security review of invite onboarding (docs/specs/s4-invite-onboarding.md
-- §3.6 and §6, 18 Dec 2026).
--
-- 1. rate_limit_hit reads the count before writing and stops writing once the limit is reached,
--    so a flood from one address no longer queues on that counter's row lock; a held lock gives
--    up after 100 ms (an error, which the caller answers with 503, never "allowed").
-- 2. workspaces_held_invite_inviter_name: the preview reads only the inviter's display name,
--    keyed on the held token, instead of opening a transaction as the inviter.
-- 3. workspaces_my_open_invites names the inviter only while they are a member of the invite's
--    workspace, the rule the member list already follows (Q8).
-- 4. An index for the pending-invites lookup by email.
--
-- Security: the counters keep SHA-256(scope|subject). That hides tokens, but an IPv4 address can
-- be recovered from it by trying all 2^32; rows live one day and only s4_migrator reads key_hash.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

CREATE OR REPLACE FUNCTION rate_limit_hit(p_key_hash bytea, p_window_seconds integer, p_limit integer)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
  SET lock_timeout = '100ms'
AS $$
DECLARE
  v_window timestamptz;
  v_hits integer;
BEGIN
  IF p_key_hash IS NULL OR pg_catalog.octet_length(p_key_hash) <> 32
    OR p_window_seconds IS NULL OR p_window_seconds < 1
    OR p_limit IS NULL OR p_limit < 1
  THEN
    RAISE EXCEPTION 'rate_limit_hit: invalid arguments'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_window := pg_catalog.date_bin(
    pg_catalog.make_interval(secs => p_window_seconds),
    pg_catalog.now(),
    TIMESTAMPTZ '2000-01-01 00:00:00+00'
  );
  -- A count only grows within its window, so refusing on this unlocked read never lets an extra
  -- request through.
  SELECT c."hits" INTO v_hits
  FROM public.rate_limit_counters AS c
  WHERE c."key_hash" = p_key_hash AND c."window_start" = v_window;
  IF v_hits IS NOT NULL AND v_hits >= p_limit THEN
    RETURN false;
  END IF;
  INSERT INTO public.rate_limit_counters AS c ("key_hash", "window_start", "hits")
  VALUES (p_key_hash, v_window, 1)
  ON CONFLICT ("key_hash", "window_start") DO UPDATE SET "hits" = c."hits" + 1
  RETURNING c."hits" INTO v_hits;
  RETURN v_hits <= p_limit;
END;
$$;

-- The display name of the inviter of the invite whose token the caller holds. Security: keyed
-- only on app.invite_token_hash (the preview sets nothing else), returns no other column, and
-- null once the inviter is no longer a member of the invite's workspace or their row is gone.
-- Raises without a held token, because a missing context is a bug.
CREATE FUNCTION workspaces_held_invite_inviter_name()
  RETURNS text
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_hash bytea := pg_catalog.decode(
    NULLIF(pg_catalog.current_setting('app.invite_token_hash', true), ''),
    'hex'
  );
BEGIN
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'workspaces_held_invite_inviter_name: no invite token in context'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (
    SELECT inviter.display_name
    FROM public.invites AS i
    JOIN public.users AS inviter ON inviter.id = i.created_by
    JOIN public.memberships AS m ON m.workspace_id = i.workspace_id AND m.user_id = i.created_by
    WHERE i.token_hash = v_hash
  );
END;
$$;
REVOKE ALL ON FUNCTION workspaces_held_invite_inviter_name() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspaces_held_invite_inviter_name() TO s4_app;

-- Same result columns as before, so it is replaced in place and keeps its grants.
CREATE OR REPLACE FUNCTION workspaces_my_open_invites()
  RETURNS TABLE (
    invite_id uuid,
    workspace_name text,
    inviter_display_name text,
    role text,
    expires_at timestamptz
  )
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id uuid := NULLIF(pg_catalog.current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'workspaces_my_open_invites: no user in context'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT i.id, w.name, inviter.display_name, i.role, i.expires_at
    FROM public.invites AS i
    JOIN public.users AS me ON me.id = v_user_id AND me.email = i.email
    JOIN public.workspaces AS w ON w.id = i.workspace_id AND w.status = 'active'
    LEFT JOIN public.users AS inviter
      ON inviter.id = i.created_by
      AND EXISTS (
        SELECT 1 FROM public.memberships AS m
        WHERE m.workspace_id = i.workspace_id AND m.user_id = i.created_by
      )
    WHERE i.accepted_at IS NULL
      AND i.expires_at > pg_catalog.now()
    ORDER BY i.id;
END;
$$;

CREATE INDEX "ix_invites__email__open" ON "invites" ("email") WHERE "accepted_at" IS NULL;
