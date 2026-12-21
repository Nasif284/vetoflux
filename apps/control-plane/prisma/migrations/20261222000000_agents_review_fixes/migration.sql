-- Fixes from the review of agents and upstreams (docs/specs/s4-agents-upstreams.md §2.2, §3.1).
--
-- 1. A NULL array passes a CHECK (the CHECK evaluates to NULL), so a listed grant could be stored
--    with no tool list. Prisma creates list columns without NOT NULL; a CHECK refuses NULL instead.
-- 2. The 365-day expiry cap is measured from created_at, which the app writes; a created_at in the
--    future would move the cap. Time only moves forward, so a row that passes stays valid.
-- 3. A full index for listing an agent's keys (revoked ones too) and for the composite FK.
-- 4. base_url refuses whitespace, control characters and backslashes, as the domain does: URL
--    parsers drop or reinterpret them, so two parsers could read two different hosts.
-- 5. upstreams_grant_count leaves out the grants of archived agents. Their grants can no longer
--    be removed and archived agents never get a new grant, so counting them pinned the upstream.
--
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

-- Security: a "listed" grant with a NULL list must never reach a bundle reader.
ALTER TABLE "agent_grants"
  ADD CONSTRAINT "ck_agent_grants__arrays_not_null"
    CHECK ("allowed_tool_names" IS NOT NULL AND "allowed_models" IS NOT NULL);

ALTER TABLE "agent_keys"
  ADD CONSTRAINT "ck_agent_keys__created_at"
    CHECK ("created_at" <= now() + interval '1 minute');

ALTER TABLE "upstreams"
  ADD CONSTRAINT "ck_upstreams__base_url_characters"
    CHECK ("base_url" !~ '[[:space:][:cntrl:]\\]');

CREATE INDEX "ix_agent_keys__workspace_id__agent_id" ON "agent_keys"("workspace_id", "agent_id");

CREATE OR REPLACE FUNCTION upstreams_grant_count(p_upstream_id uuid)
  RETURNS integer
  LANGUAGE plpgsql STABLE SECURITY INVOKER
  SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_workspace_id uuid := NULLIF(pg_catalog.current_setting('app.workspace_id', true), '')::uuid;
BEGIN
  IF v_workspace_id IS NULL THEN
    RAISE EXCEPTION 'upstreams_grant_count: no workspace context'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (
    SELECT pg_catalog.count(*)::integer
    FROM public.agent_grants AS g
    JOIN public.agents AS a ON a.workspace_id = g.workspace_id AND a.id = g.agent_id
    WHERE g.upstream_id = p_upstream_id
      AND g.workspace_id = v_workspace_id
      AND a.archived_at IS NULL
  );
END;
$$;
