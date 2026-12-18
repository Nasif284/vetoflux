-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

DROP FUNCTION IF EXISTS workspaces_my_invite_token_hash(uuid);
DROP FUNCTION IF EXISTS workspaces_my_open_invites();
DROP POLICY IF EXISTS "definer_lookup" ON "invites";

-- The member list as before: without invited_by and the inviter's name.
DROP FUNCTION IF EXISTS workspaces_member_profiles(uuid);
CREATE FUNCTION workspaces_member_profiles(p_workspace_id uuid)
  RETURNS TABLE (
    membership_id uuid,
    user_id uuid,
    role text,
    version integer,
    joined_at timestamptz,
    email citext,
    display_name text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT m.id, m.user_id, m.role, m.version, m.created_at, u.email, u.display_name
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
REVOKE ALL ON FUNCTION workspaces_member_profiles(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspaces_member_profiles(uuid) TO s4_app;
