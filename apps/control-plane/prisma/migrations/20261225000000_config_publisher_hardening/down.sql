-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Stop the config publisher first: its code calls the three-argument function. No data is lost.
-- Afterwards delete this migration's row from _prisma_migrations, or `prisma migrate deploy` will
-- treat it as applied.

DROP FUNCTION IF EXISTS config_request_publication_for(uuid, text, bigint);

CREATE FUNCTION config_request_publication_for(p_workspace_id uuid, p_reason text)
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
  UPDATE public.workspaces AS w
  SET config_version = w.config_version + 1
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
REVOKE ALL ON FUNCTION config_request_publication_for(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION config_request_publication_for(uuid, text) TO s4_publisher;

ALTER TABLE "tools"
  ALTER COLUMN "reads_private" SET DEFAULT false,
  ALTER COLUMN "reads_untrusted" SET DEFAULT false,
  ALTER COLUMN "sends_external" SET DEFAULT false,
  ALTER COLUMN "writes_data" SET DEFAULT false;

REVOKE SELECT ("id") ON "config_publications" FROM s4_publisher;

ALTER POLICY "config_publisher_queue_finish" ON "config_publications"
  USING ("redis_status" = 'pending')
  WITH CHECK ("redis_status" IN ('written', 'superseded', 'failed'));
