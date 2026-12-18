-- Invite onboarding (docs/specs/s4-invite-onboarding.md §3.6, Q8 and Q10, decided 18 Dec 2026):
-- pending invites by the caller's email, accept by invite id, and the inviter in the member list.
--
-- Security: each function is SECURITY DEFINER, owned by s4_migrator, with search_path pinned
-- (pg_temp last) and every name schema-qualified. EXECUTE is revoked from PUBLIC and granted to
-- s4_app only. The two caller functions raise without app.user_id, because a missing context is
-- a bug and an empty answer would hide it. No policy given to s4_app changes.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

-- definer_lookup: the functions run as their owner, and FORCE applies row-level security to it
-- too. Read-only, and it gives s4_app nothing. workspaces, memberships and users have theirs.
CREATE POLICY "definer_lookup" ON "invites"
  FOR SELECT TO s4_migrator USING (true);

-- Pending invites of the signed-in user: open, unexpired invites of active workspaces whose email
-- is the caller's own. Security: a function, not a policy keyed on the email, so no transaction
-- that sets app.user_id gains a path into invites (and token_hash). Never returns token_hash or
-- an email. The inviter's name is null if that user row is gone.
CREATE FUNCTION workspaces_my_open_invites()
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
    LEFT JOIN public.users AS inviter ON inviter.id = i.created_by
    WHERE i.accepted_at IS NULL
      AND i.expires_at > pg_catalog.now()
    ORDER BY i.id;
END;
$$;

-- The token hash of one of the caller's invites, so accept-by-id runs the same accept as a link
-- (the membership insert still passes only invite_acceptance). Security: null unless the invite is
-- addressed to the caller's email and is open or accepted by the caller, so another person's
-- invite id answers exactly like an unknown one. The hash is a lookup key; no route redeems it.
CREATE FUNCTION workspaces_my_invite_token_hash(p_invite_id uuid)
  RETURNS bytea
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id uuid := NULLIF(pg_catalog.current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'workspaces_my_invite_token_hash: no user in context'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (
    SELECT i.token_hash
    FROM public.invites AS i
    JOIN public.users AS me ON me.id = v_user_id AND me.email = i.email
    WHERE i.id = p_invite_id
      AND (i.accepted_at IS NULL OR i.accepted_by = v_user_id)
  );
END;
$$;

-- Postgres cannot change a function's result columns in place, so it is dropped and created again
-- with invited_by and the inviter's name. Security: the name only while the inviter is still a
-- member of the same workspace (Q8), so it still names members of that workspace only; the guard
-- and the profile-only columns are as before.
DROP FUNCTION workspaces_member_profiles(uuid);

CREATE FUNCTION workspaces_member_profiles(p_workspace_id uuid)
  RETURNS TABLE (
    membership_id uuid,
    user_id uuid,
    role text,
    version integer,
    joined_at timestamptz,
    email citext,
    display_name text,
    invited_by uuid,
    inviter_display_name text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT m.id, m.user_id, m.role, m.version, m.created_at, u.email, u.display_name,
         m.invited_by,
         (
           SELECT iu.display_name
           FROM public.users AS iu
           JOIN public.memberships AS im
             ON im.user_id = iu.id AND im.workspace_id = m.workspace_id
           WHERE iu.id = m.invited_by
         )
  FROM public.memberships AS m
  JOIN public.users AS u ON u.id = m.user_id
  WHERE m.workspace_id = p_workspace_id
    AND p_workspace_id = NULLIF(pg_catalog.current_setting('app.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.memberships AS me
      WHERE me.workspace_id = p_workspace_id
        AND me.user_id = NULLIF(pg_catalog.current_setting('app.user_id', true), '')::uuid
    );
$$;

-- Postgres lets every role (PUBLIC) execute a new function. Only s4_app may call these.
REVOKE ALL ON FUNCTION workspaces_my_open_invites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspaces_my_open_invites() TO s4_app;
REVOKE ALL ON FUNCTION workspaces_my_invite_token_hash(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspaces_my_invite_token_hash(uuid) TO s4_app;
REVOKE ALL ON FUNCTION workspaces_member_profiles(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspaces_member_profiles(uuid) TO s4_app;
