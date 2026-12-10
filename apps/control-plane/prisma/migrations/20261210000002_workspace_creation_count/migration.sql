-- The per-user workspace cap (spec Q11: 10 workspaces created per user), from the s4-workspaces
-- review (10 Dec 2026).
--
-- The count used to run as s4_app under row-level security, which shows only workspaces the
-- caller is still a member of. A user could create a workspace, make a second account owner,
-- leave, and repeat without limit, each workspace with its own invite allowance. This function
-- counts every workspace the user created, left or not.
--
-- Security: it takes no word from the caller about who they are beyond p_user_id, and raises
-- unless that is the user in app.user_id, because a wrong context is a bug and a 0 would let the
-- cap pass. It also takes a per-user advisory lock until the transaction ends, so two parallel
-- creates by one user cannot both count before either commits. VOLATILE, so the count after the
-- lock sees what the other transaction committed. search_path is pinned and every name is
-- schema-qualified, as in the other definer functions.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

-- definer_lookup: the function runs as its owner, s4_migrator, and FORCE applies row-level
-- security to it too. Read-only, and it gives s4_app nothing.
CREATE POLICY "definer_lookup" ON "workspaces"
  FOR SELECT TO s4_migrator USING (true);

CREATE FUNCTION workspaces_count_created_by(p_user_id uuid)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_user_id IS NULL
    OR p_user_id IS DISTINCT FROM
      NULLIF(pg_catalog.current_setting('app.user_id', true), '')::uuid
  THEN
    RAISE EXCEPTION 'workspaces_count_created_by: not in this user''s context'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('workspaces_created_by:' || p_user_id::pg_catalog.text, 0)
  );
  RETURN (
    SELECT pg_catalog.count(*)::integer FROM public.workspaces AS w
    WHERE w.created_by = p_user_id
  );
END;
$$;

-- Postgres lets every role (PUBLIC) execute a new function. Only s4_app may call it.
REVOKE ALL ON FUNCTION workspaces_count_created_by(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspaces_count_created_by(uuid) TO s4_app;
