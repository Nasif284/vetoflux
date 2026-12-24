-- The config publisher's own login, s4_publisher: what it may read to build a workspace's bundle,
-- which publication rows it may finish, and the function it uses to rebuild Redis after a loss
-- (docs/specs/s4-tools-config-publish.md §3.8, §3.10; Q7).
--
-- Runs as s4_migrator. The login must exist first: docker/postgres/init creates it on an empty
-- volume, testkit in tests, Terraform in AWS. Reversible with down.sql beside this file, run by
-- hand.

-- config_publisher_read: one workspace at a time, the one in app.workspace_id. No context means no
-- rows.
CREATE POLICY "config_publisher_read" ON "workspaces"
  FOR SELECT TO s4_publisher
  USING ("id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY "config_publisher_read" ON "agents"
  FOR SELECT TO s4_publisher
  USING ("workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY "config_publisher_read" ON "agent_keys"
  FOR SELECT TO s4_publisher
  USING ("workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY "config_publisher_read" ON "agent_grants"
  FOR SELECT TO s4_publisher
  USING ("workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY "config_publisher_read" ON "upstreams"
  FOR SELECT TO s4_publisher
  USING ("workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY "config_publisher_read" ON "upstream_credentials"
  FOR SELECT TO s4_publisher
  USING ("workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY "config_publisher_read" ON "tools"
  FOR SELECT TO s4_publisher
  USING ("workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

CREATE POLICY "config_publisher_read" ON "tool_fingerprints"
  FOR SELECT TO s4_publisher
  USING ("workspace_id" = NULLIF(current_setting('app.workspace_id', true), '')::uuid);

-- config_publisher_queue: the publisher looks for work across workspaces, and these rows hold no
-- configuration. Security: only a pending row can change, and only into a finished one, so a
-- published version can never be rewritten.
CREATE POLICY "config_publisher_queue" ON "config_publications"
  FOR SELECT TO s4_publisher
  USING (true);

CREATE POLICY "config_publisher_queue_finish" ON "config_publications"
  FOR UPDATE TO s4_publisher
  USING ("redis_status" = 'pending')
  WITH CHECK ("redis_status" IN ('written', 'superseded', 'failed'));

-- Security: exactly the columns a bundle needs, so a bug in the publisher cannot leak the rest. It
-- never reads a tool definition, a description, a credential hint or a person's id.
GRANT SELECT (
  "id", "status", "time_zone", "active_policy_version_id", "config_version",
  "fail_mode_write_tools", "fail_mode_read_tools", "daily_budget_micros", "restore_llm_replies"
) ON "workspaces" TO s4_publisher;

GRANT SELECT (
  "id", "workspace_id", "name", "environment", "status", "daily_budget_micros",
  "session_budget_micros", "max_identical_calls", "loop_window_seconds", "max_calls_per_minute",
  "max_calls_per_day", "archived_at"
) ON "agents" TO s4_publisher;

GRANT SELECT (
  "id", "workspace_id", "agent_id", "mode", "key_hash", "expires_at", "revoked_at"
) ON "agent_keys" TO s4_publisher;

GRANT SELECT (
  "workspace_id", "agent_id", "upstream_id", "tool_scope", "allowed_tool_names", "allowed_models",
  "max_output_tokens"
) ON "agent_grants" TO s4_publisher;

GRANT SELECT (
  "id", "workspace_id", "name", "kind", "provider", "base_url", "transport", "auth_type",
  "auth_header_name", "status", "archived_at"
) ON "upstreams" TO s4_publisher;

GRANT SELECT (
  "workspace_id", "upstream_id", "credential_version", "ciphertext", "nonce", "wrapped_dek",
  "kek_id", "is_current"
) ON "upstream_credentials" TO s4_publisher;

GRANT SELECT (
  "id", "workspace_id", "upstream_id", "name", "approved_fingerprint_id", "status",
  "reads_private", "reads_untrusted", "sends_external", "writes_data", "can_receive_pii",
  "archived_at"
) ON "tools" TO s4_publisher;

GRANT SELECT (
  "id", "workspace_id", "tool_id", "description_hash", "schema_hash"
) ON "tool_fingerprints" TO s4_publisher;

GRANT SELECT ("workspace_id", "config_version", "redis_status", "created_at")
  ON "config_publications" TO s4_publisher;
GRANT UPDATE ("redis_status", "bundle_hash", "error", "published_at")
  ON "config_publications" TO s4_publisher;

-- The rebuild after Redis lost its data: the same as config_request_publication, for the reason
-- 'manual' only. Security: the caller must name the workspace it already has in context, so the
-- definer_write policies still limit what this function can write. As in the other functions,
-- search_path is pinned with pg_temp last and every name is schema-qualified.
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
