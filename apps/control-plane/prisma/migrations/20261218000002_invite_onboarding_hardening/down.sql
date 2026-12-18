-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy`
-- will treat it as applied.

DROP INDEX IF EXISTS "ix_invites__email__open";
DROP FUNCTION IF EXISTS workspaces_held_invite_inviter_name();

-- workspaces_my_open_invites as before: the inviter's name whether or not they are a member.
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
    LEFT JOIN public.users AS inviter ON inviter.id = i.created_by
    WHERE i.accepted_at IS NULL
      AND i.expires_at > pg_catalog.now()
    ORDER BY i.id;
END;
$$;

-- rate_limit_hit as before: always writes, no lock_timeout. CREATE OR REPLACE cannot drop a SET
-- clause, so the function is dropped and created again, then granted again.
DROP FUNCTION IF EXISTS rate_limit_hit(bytea, integer, integer);
CREATE FUNCTION rate_limit_hit(p_key_hash bytea, p_window_seconds integer, p_limit integer)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_hits integer;
BEGIN
  IF p_key_hash IS NULL OR pg_catalog.octet_length(p_key_hash) <> 32
    OR p_window_seconds IS NULL OR p_window_seconds < 1
    OR p_limit IS NULL OR p_limit < 1
  THEN
    RAISE EXCEPTION 'rate_limit_hit: invalid arguments'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  INSERT INTO public.rate_limit_counters AS c ("key_hash", "window_start", "hits")
  VALUES (
    p_key_hash,
    pg_catalog.date_bin(
      pg_catalog.make_interval(secs => p_window_seconds),
      pg_catalog.now(),
      TIMESTAMPTZ '2000-01-01 00:00:00+00'
    ),
    1
  )
  ON CONFLICT ("key_hash", "window_start") DO UPDATE SET "hits" = c."hits" + 1
  RETURNING c."hits" INTO v_hits;
  RETURN v_hits <= p_limit;
END;
$$;
REVOKE ALL ON FUNCTION rate_limit_hit(bytea, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rate_limit_hit(bytea, integer, integer) TO s4_app;
