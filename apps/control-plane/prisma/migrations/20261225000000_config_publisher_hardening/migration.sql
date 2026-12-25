-- Hardening after the review of 25 Dec 2026 (docs/specs/s4-tools-config-publish.md §3.8, §3.10):
-- the publisher finishes rows of one workspace at a time, it can publish above the version Redis
-- already holds, and a tool can no longer be stored without its labels.
--
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

-- Security: a wrong WHERE in the publisher can no longer finish another workspace's publication,
-- which would leave a revocation unpublished.
ALTER POLICY "config_publisher_queue_finish" ON "config_publications"
  USING (
    "redis_status" = 'pending'
    AND "workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
  )
  WITH CHECK (
    "redis_status" IN ('written', 'superseded', 'failed')
    AND "workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
  );

-- The row id goes into the Redis pointer, so a version number that is used again after a database
-- restore is not mistaken for the publication Redis already has.
GRANT SELECT ("id") ON "config_publications" TO s4_publisher;

-- Security: false is the permissive value for the taint labels, so a writer must state each one.
ALTER TABLE "tools"
  ALTER COLUMN "reads_private" DROP DEFAULT,
  ALTER COLUMN "reads_untrusted" DROP DEFAULT,
  ALTER COLUMN "sends_external" DROP DEFAULT,
  ALTER COLUMN "writes_data" DROP DEFAULT;

-- The same function with p_above: the new version is higher than the workspace's own and than
-- p_above, the version Redis holds. After a database restore Redis can be ahead, and without this
-- nothing could be published until enough changes had been made.
DROP FUNCTION config_request_publication_for(uuid, text);

CREATE FUNCTION config_request_publication_for(p_workspace_id uuid, p_reason text, p_above bigint)
  RETURNS bigint
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_context_id uuid := NULLIF(pg_catalog.current_setting('app.workspace_id', true), '')::uuid;
  v_config_version bigint;
  v_policy_version_id uuid;
BEGIN
  IF v_context_id IS NULL OR p_workspace_id IS DISTINCT FROM v_context_id THEN
    RAISE EXCEPTION 'config_request_publication_for: not in this workspace''s context'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_reason IS DISTINCT FROM 'manual' THEN
    RAISE EXCEPTION 'config_request_publication_for: invalid reason'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_above IS NULL OR p_above < 0 THEN
    RAISE EXCEPTION 'config_request_publication_for: invalid version'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE public.workspaces AS w
  SET config_version = GREATEST(w.config_version, p_above) + 1
  WHERE w.id = p_workspace_id
  RETURNING w.config_version, w.active_policy_version_id
  INTO v_config_version, v_policy_version_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'config_request_publication_for: workspace not found'
      USING ERRCODE = 'no_data_found';
  END IF;
  INSERT INTO public.config_publications
    (id, workspace_id, config_version, policy_version_id, reason, redis_status)
  VALUES
    (pg_catalog.gen_random_uuid(), p_workspace_id, v_config_version, v_policy_version_id,
      p_reason, 'pending');
  RETURN v_config_version;
END;
$$;

-- Postgres lets every role (PUBLIC) execute a new function. Only s4_publisher may call this one.
REVOKE ALL ON FUNCTION config_request_publication_for(uuid, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION config_request_publication_for(uuid, text, bigint) TO s4_publisher;
