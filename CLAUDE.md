# Vetoflux

Security gateway for AI agents: every MCP tool call and LLM request passes through it and gets
allowed, blocked, masked or held for human approval. A bug here is a security bug. Correctness
and safe failure beat speed and cleverness.

## Map
- `apps/edge-gateway` (S1, TS, Fastify) — hot path. Reads only Redis. Fails CLOSED.
- `apps/policy-engine` (S2, Python, grpc.aio) — verdicts. Deterministic, no network calls.
- `apps/approvals` (S3, TS, Fastify + Slack Bolt, Prisma, pg-boss)
- `apps/control-plane` (S4, TS, NestJS on Fastify, Prisma, own auth)
- `apps/audit-ledger` (S5, TS) — append-only, hash-chained, KMS-signed checkpoints
- `apps/insights` (S6, Python, FastAPI, ClickHouse, Procrastinate)
- `apps/dashboard` — React + Vite SPA, static files only, no business logic
- `packages/` — proto, events, errors, auth, logger, config, crypto, testkit
- Plan docs (source of truth): `docs/plan/` — HLD, modules, DB design, API, timeline
- Feature specs: `docs/specs/`. The task in progress: `docs/tasks/CURRENT.md`

## Commands
- Install: `pnpm install` · Python: `uv sync` inside the service folder
- Layer check: `pnpm depcruise` · Python: `uv run lint-imports`
- Build/typecheck/lint/test one app: `pnpm turbo run typecheck lint test --filter=<app>`
- Only what changed: `pnpm turbo run typecheck lint test --filter=...[origin/main]`
- Python: `uv run ruff check . && uv run mypy . && uv run pytest`
- Codegen after editing proto: `pnpm buf generate`
- Local stack: `docker compose up -d` (Postgres, Redis, Kafka, ClickHouse)

## How we work (always)
1. No code without a spec in `docs/specs/` that I approved. Use `/plan-feature` first.
2. Tests first for any security behaviour: write the failing test, then the code.
3. One task per session. Update `docs/tasks/CURRENT.md` when a step finishes.
4. Before saying "done": typecheck, lint and tests pass for every touched app. Paste the result.
5. Never weaken a test, skip a test, or add `any`/`# type: ignore` to make something pass.
   If a test seems wrong, stop and tell me.
6. Stay inside the task. Don't refactor unrelated code or add dependencies without asking.

## Security rules (non-negotiable)
- Fail closed: any error, timeout or unknown state in S1/S2 means BLOCK, never allow.
- Validate every external input with a schema (Fastify JSON Schema / Pydantic) at the boundary.
- Secrets only from config/env through `packages/config`. Never log secrets, tokens, API keys,
  prompts or tool arguments in plain text; use the redacting logger in `packages/logger`.
- Crypto only through `packages/crypto` (AES-256-GCM with associated data, Argon2id, KMS).
  Never write new crypto. Compare secrets with constant-time functions.
- Every Postgres query in S4/S3 runs with the workspace RLS context set. No raw SQL built by
  string concatenation; parameters only.
- Audit events are append-only. Never add UPDATE/DELETE paths to audit tables.
- New dependency = ask first, and say why plus its maintenance status.

## Human-review zones
Changes under these paths need my explicit review before merge, even if all checks pass:
`packages/crypto`, `packages/auth`, `apps/control-plane/src/modules/identity`,
`apps/control-plane/src/shared/interface/http` (guards, filters, pipes, decorators, hooks),
`apps/control-plane/src/app.module.ts`, `app.factory.ts` and `app-overrides.ts` (guard bindings
and startup checks), `apps/edge-gateway/src/verdict`,
`apps/policy-engine`, `apps/audit-ledger`, `packages/testkit/src/postgres` (it decides the
rights every RLS test runs with), any `migrations/`, any `*.proto`.
Also anything that checks a PR or pins dependencies: `.github/`, `.claude/`, lint and layer
configs, lockfiles, `package.json`, `pyproject.toml` (listed in `.github/CODEOWNERS`).

## Architecture
Every service follows Clean Architecture: `domain` ← `application` (use cases + ports) ←
`interface` (inbound adapters) / `infrastructure` (outbound adapters) ← `main` (wiring).
Dependencies point inward only. S4 is module first (`src/modules/<module>/<layers>`); every
other service is layer first. Each layer is split by kind (`ports/repositories/`,
`ports/services/`, `domain/entities/`...), files end in their role (`.use-case.ts`, `.port.ts`).
Unit tests beside the file; fakes, integration and e2e tests in the app's `test/`.
Reference: `docs/architecture/conventions.md`; rules: `.claude/rules/architecture.md`;
per-service folders: `docs/architecture/service-layouts.md`. Checked by `pnpm depcruise` and
`uv run lint-imports`. New use case → `/new-use-case <service> <name>`.

## The developer is learning
I read and study every commit. Prefer clear, conventional code over clever code, name things
plainly, and add a short comment where a security reason isn't obvious from the code.

## Errors and contracts
- Error codes come from `packages/errors`; JSON-RPC codes for MCP (held = -32002 + approval_id).
- Contracts are generated (proto → TS/Python, OpenAPI from NestJS). Change the contract, then
  regenerate; never hand-edit generated code.
