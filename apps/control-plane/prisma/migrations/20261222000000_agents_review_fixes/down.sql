-- Reverses migration.sql. Run by hand as s4_migrator; Prisma never runs it.
-- Afterwards delete this migration's row from _prisma_migrations.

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
    SELECT pg_catalog.count(*)::integer FROM public.agent_grants AS g
    WHERE g.upstream_id = p_upstream_id AND g.workspace_id = v_workspace_id
  );
END;
$$;

ALTER TABLE "upstreams" DROP CONSTRAINT IF EXISTS "ck_upstreams__base_url_characters";
DROP INDEX IF EXISTS "ix_agent_keys__workspace_id__agent_id";
ALTER TABLE "agent_keys" DROP CONSTRAINT IF EXISTS "ck_agent_keys__created_at";
ALTER TABLE "agent_grants" DROP CONSTRAINT IF EXISTS "ck_agent_grants__arrays_not_null";
