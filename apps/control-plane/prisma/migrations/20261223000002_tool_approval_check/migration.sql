-- A tool's approved fingerprint must be one that a person approved. The use cases already check
-- this; here the database refuses it too, so a bug cannot make an unreviewed tool usable
-- (docs/specs/s4-tools-config-publish.md §3.10).
--
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand. It checks changes
-- from now on, not rows that are already stored.

-- A CHECK cannot read another table, so this is a constraint trigger. SECURITY INVOKER: row-level
-- security applies, and a fingerprint the caller cannot see counts as not approved.
CREATE FUNCTION tools_check_approved_fingerprint()
  RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER
  SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.tool_fingerprints AS f
    WHERE f.id = NEW.approved_fingerprint_id
      AND f.tool_id = NEW.id
      AND f.workspace_id = NEW.workspace_id
      AND f.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'the approved fingerprint of a tool is not approved'
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'ctr_tools__approved_fingerprint_is_approved',
            TABLE = 'tools';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION tools_check_approved_fingerprint() FROM PUBLIC;

-- Checked at commit, like the foreign keys beside it, so the review and the tool can be saved in
-- either order. A review is final (fingerprint_review_once), so an approval cannot be undone later.
CREATE CONSTRAINT TRIGGER "ctr_tools__approved_fingerprint_is_approved"
  AFTER INSERT OR UPDATE OF "approved_fingerprint_id" ON "tools"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW."approved_fingerprint_id" IS NOT NULL)
  EXECUTE FUNCTION tools_check_approved_fingerprint();
