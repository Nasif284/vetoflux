-- Fixed-window rate limits for the public invite routes (docs/specs/s4-invite-onboarding.md §3.6,
-- Q3 = A and Q4, decided 18 Dec 2026): preview per IP, invite sign-up per IP and per token.
--
-- Security: the table keeps only SHA-256(scope|subject), never an IP, token or email. s4_app has
-- no grant on it and counts only through rate_limit_hit, one atomic statement on its own
-- connection, so parallel requests cannot all pass and a request that fails later still counts.
-- Bad arguments raise instead of allowing. s4_system may delete only windows older than a day.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

CREATE TABLE "rate_limit_counters" (
    "key_hash" BYTEA NOT NULL,
    "window_start" TIMESTAMPTZ NOT NULL,
    "hits" INTEGER NOT NULL,

    CONSTRAINT "rate_limit_counters_pkey" PRIMARY KEY ("key_hash", "window_start"),
    CONSTRAINT "ck_rate_limit_counters__key_hash" CHECK (octet_length("key_hash") = 32),
    CONSTRAINT "ck_rate_limit_counters__hits" CHECK ("hits" >= 1)
);

CREATE INDEX "ix_rate_limit_counters__window_start" ON "rate_limit_counters"("window_start");

ALTER TABLE "rate_limit_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rate_limit_counters" FORCE ROW LEVEL SECURITY;

-- definer_write: rate_limit_hit runs as its owner, and FORCE applies row-level security to it
-- too. It gives s4_app nothing; s4_app has no grant on the table.
CREATE POLICY "definer_write" ON "rate_limit_counters"
  FOR ALL TO s4_migrator USING (true) WITH CHECK (true);

-- Adds one hit to the current window and answers whether the count is still within p_limit.
-- VOLATILE: it writes. The window starts at a multiple of p_window_seconds (date_bin), so every
-- replica agrees on it.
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

-- Postgres lets every role (PUBLIC) execute a new function. Only s4_app may call it.
REVOKE ALL ON FUNCTION rate_limit_hit(bytea, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rate_limit_hit(bytea, integer, integer) TO s4_app;

-- Clean-up by s4_system: 1 day after window_start (the retention table in the db doc).
GRANT SELECT ("window_start") ON "rate_limit_counters" TO s4_system;
GRANT DELETE ON "rate_limit_counters" TO s4_system;
CREATE POLICY "retention_read" ON "rate_limit_counters"
  FOR SELECT TO s4_system
  USING ("window_start" < now() - interval '1 day');
CREATE POLICY "retention_delete" ON "rate_limit_counters"
  FOR DELETE TO s4_system
  USING ("window_start" < now() - interval '1 day');
