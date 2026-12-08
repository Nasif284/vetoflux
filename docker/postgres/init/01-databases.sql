-- One database per service that owns Postgres data (docs/plan/modules.md §8).
-- Runs once, when the local Postgres data volume is empty.
-- Per-service logins and grants come with each service's first migration (spec Q14).

CREATE DATABASE vf_control;        -- S4 control plane
CREATE DATABASE vf_approvals;      -- S3 approvals
CREATE DATABASE vf_audit;          -- S5 audit ledger
CREATE DATABASE vf_insights_meta;  -- S6 insights (alert rules, jobs)

-- Postgres lets every role connect to a new database by default. Take that away, so each
-- service login must be granted CONNECT to its own database only.
REVOKE ALL ON DATABASE vf_control FROM PUBLIC;
REVOKE ALL ON DATABASE vf_approvals FROM PUBLIC;
REVOKE ALL ON DATABASE vf_audit FROM PUBLIC;
REVOKE ALL ON DATABASE vf_insights_meta FROM PUBLIC;

-- citext (case-insensitive emails) is created here, by the superuser, so the S4 migrator needs
-- no CREATE right on the database. In AWS, infrastructure code does the same.
\connect vf_control
CREATE EXTENSION IF NOT EXISTS citext;
