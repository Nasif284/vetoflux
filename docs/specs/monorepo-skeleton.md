# Spec · monorepo-skeleton

Status: APPROVED (2 Dec 2026) · Branch: `chore/monorepo-skeleton` · Planned: 2 Dec 2026
Source: `docs/plan/timeline.md` Week 1, Day 1 and `docs/tasks/CURRENT.md`

> Day 1: "monorepo (apps/, packages/), Protobuf contracts with buf, Docker Compose with Postgres,
> Redis, Kafka, ClickHouse; CI on pull requests" (timeline.md, Week 1)

**Goal:** a pnpm + Turborepo + uv monorepo where every service folder exists with its Clean
Architecture layers, the shared `config`/`errors`/`logger` stubs work and are tested, `buf generate`
works, the local data stack starts healthy with Compose, and CI checks every pull request.

**Out of scope:** any service behaviour (no Fastify/NestJS/grpc.aio servers, no routes, no use
cases, no database tables or migrations). See Non-goals for the full list.

---

## 1. Scope

From `docs/tasks/CURRENT.md`:

- pnpm workspace + Turborepo: `apps/` and `packages/` folders per `docs/architecture/service-layouts.md`
- `packages/proto` with `buf.yaml`, `buf.gen.yaml`; `pnpm buf generate` works
- `packages/config`, `errors`, `logger` stubs (config validates env and fails closed)
- `docker-compose.yml`: Postgres, Redis, Kafka, ClickHouse with health checks
- `pnpm depcruise` and `uv run lint-imports` run and pass on the empty skeleton
- GitHub Actions on pull requests: install, typecheck, lint, test, depcruise, gitleaks

## 2. Non-goals (explicit)

- No framework or driver dependencies in apps: Fastify, NestJS, Prisma, ioredis, grpc-js,
  Kafka clients, Slack Bolt, pg-boss, React, Vite, grpcio, FastAPI, SQLAlchemy. Each arrives with
  the first task that uses it.
- No domain types, use cases, ports or adapters. Layer folders exist; they are empty.
- No `packages/crypto`, `packages/auth`, `packages/testkit` folders. `crypto` and `auth` are
  human-review zones and get their own specs (Day 2 sign-in, Day 4 keys).
- No Python versions of `config`/`logger`/`errors` (see Q10).
- No gRPC service definitions (`policy_engine.proto`, `approvals.proto`): their message fields
  are not in the repo docs (see Q2).
- No `buf breaking` in CI yet: there is no proto on `main` to compare against. It is added in the
  first PR after protos exist on `main`.
- No Prisma/Alembic migrations, no table grants, no Redis ACL users, no Kafka topic creation
  (topics are created explicitly by the first producer's task, week 2).
- No MinIO, no service containers in Compose, no OpenTelemetry/Prometheus (see Q13).
- No dashboard shell: `apps/dashboard` is a placeholder package only (React + Vite is Days 6–7).
- No per-module folders inside `apps/control-plane/src/modules/`: each module folder is created by
  its own task (identity on Day 2, and so on).
- No image builds, deploy workflows, Terraform (week 5).
- Not changing `.claude/` hooks or settings (see Q15 for a conflict the user must decide).

## 3. Contracts touched

No HTTP endpoints, no gRPC methods, no Kafka topics, no tables.

### 3.1 Protobuf (only if Q2 = option a)
`EventEnvelope`, quoted from `docs/plan/db/events.txt` "Envelope":

| # | Field | Proto type | Required |
|---|---|---|---|
| 1 | `event_id` | string (UUIDv7) | Yes |
| 2 | `event_type` | string | Yes |
| 3 | `schema_version` | uint32 | Yes |
| 4 | `workspace_id` | string (UUID) | Yes — "Also the Kafka message key" |
| 5 | `occurred_at` | google.protobuf.Timestamp | Yes |
| 6 | `produced_at` | google.protobuf.Timestamp | Yes |
| 7 | `producer` | Producer { service, instance_id, build_version } | Yes |
| 8 | `trace_id`, `span_id` | string | Yes |
| 9 | `correlation_id` | string | No |
| 10 | `causation_id` | string | No |
| 20+ | `payload` | oneof of the topic's event messages | Yes |

The doc gives `trace_id` and `span_id` one row with number 8; protobuf needs two field numbers.
That is Q2b. The `payload` oneof is left out today (a oneof needs at least one member); adding
it later is a compatible change ("Add a field with a new number", events.txt "Versioning").

Location per events.txt: "packages/events/proto/vetoflux/events/v1/*.proto in the monorepo is
the source of truth." (conflicts with api.md, see Q1).

### 3.2 Error catalog (`packages/errors`)
Codes and statuses quoted from `docs/plan/api.md` "Error format":

| HTTP | Code |
|---|---|
| 400 | `VF_VALIDATION_FAILED` |
| 401 | `VF_UNAUTHENTICATED`, `VF_KEY_INVALID`, `VF_TOKEN_EXPIRED` |
| 403 | `VF_FORBIDDEN`, `VF_UPSTREAM_NOT_GRANTED` |
| 404 | `VF_NOT_FOUND` |
| 409 | `VF_VERSION_CONFLICT`, `VF_CONFLICT`, `VF_IN_USE` |
| 422 | Domain codes such as `VF_RULE_INVALID`, `VF_DRAFT_NOT_VALIDATED` |
| 429 | `VF_RATE_LIMITED`, `VF_BUDGET_EXCEEDED` |
| 503 | `VF_GATEWAY_UNAVAILABLE`, `VF_DEPENDENCY_UNAVAILABLE` |

And "Decision codes for MCP calls":

| JSON-RPC | `error.data.code` |
|---|---|
| -32001 | `VF_POLICY_BLOCKED` |
| -32002 | `VF_APPROVAL_PENDING` |
| -32003 | `VF_BUDGET_EXCEEDED` |
| -32004 | `VF_LOOP_DETECTED` |
| -32005 | `VF_TOOL_HELD` |
| -32006 | `VF_APPROVAL_REJECTED` |
| -32007 | `VF_CALL_LIMIT_REACHED` |
| -32008 | `VF_TOOL_DISABLED` |

Error shape (modules.md §9): `{ code, message, rule_id?, request_id, retryable }`.
Other codes named in api.md (`VF_APPROVAL_UNAVAILABLE`, `VF_PAYLOAD_TOO_LARGE`,
`VF_POLICY_VERSION_UNKNOWN`, …) are added by the task that first uses them. Fields the docs do not
state (for example an HTTP status for `VF_LOOP_DETECTED`) are left empty, not guessed (Q9).

### 3.3 Local databases (Compose)
From `docs/plan/modules.md` §8: Postgres `vf_control` (S4), `vf_approvals` (S3), `vf_audit` (S5),
`vf_insights_meta` (S6); ClickHouse `vf_insights` (S6). Per-service logins (`s4_app`, `s3_app`,
`s5_writer`, `s5_reader`, `s6_app`, `*_migrator`, from `db/conventions.txt`) are Q14.

## 4. Design

There is no domain or use case in this task. The "layers" here are the repo, the shared packages
and the empty service folders.

### 4.1 Repo layout after this task
```
package.json            private, packageManager pinned, engines node 22, scripts:
                        typecheck/lint/test (turbo), depcruise, buf, format
pnpm-workspace.yaml     apps/*, packages/*; onlyBuiltDependencies allow-list (pnpm 10)
turbo.json              tasks: generate → typecheck, lint, test; remote cache OFF
tsconfig.base.json      strict, noUncheckedIndexedAccess, NodeNext, verbatimModuleSyntax
eslint.config.js        typescript-eslint strict-type-checked; no-explicit-any, no-console,
                        no-non-null-assertion as errors
.prettierrc.json, .node-version (22), .editorconfig
pyproject.toml          uv workspace root (Q11); members apps/policy-engine, apps/insights
buf.yaml, buf.gen.yaml  buf v2 workspace (Q1)
docker-compose.yml, docker/postgres/init/01-databases.sql
.github/workflows/ci.yml
apps/
  edge-gateway/  approvals/  audit-ledger/   src/{domain,application/{use-cases,ports},
                                              interface,infrastructure}/ + src/main.ts
                                              (audit-ledger: main-writer.ts, main-api.ts)
  control-plane/ src/modules/ (empty) + src/main.ts
  dashboard/     package.json + tsconfig only
  policy-engine/ src/policy_engine/{domain,application/{use_cases,ports},
                 adapters/{inbound/grpc,outbound}}/__init__.py + main.py, tests/
  insights/      src/insights/{domain,application/{use_cases,ports},
                 adapters/{inbound/{http,kafka,jobs},outbound}}/ + main_api.py,
                 main_ingester.py, main_worker.py, tests/
packages/
  errors/  catalog.yaml, scripts/generate.ts, src/{index.ts, vetoflux-error.ts, generated/}
  config/  src/{index.ts, load-config.ts, fields.ts, secret.ts}
  logger/  src/{index.ts, create-logger.ts, redact-paths.ts}
  proto/   proto/vetoflux/... (gRPC, empty today)  gen/ (ignored)
  events/  proto/vetoflux/events/v1/envelope.proto  gen/ (ignored)
```
Empty folders hold a `.gitkeep`. Every TS composition root is a placeholder (`export {}` plus a
one-line comment naming the task that wires it), so `tsc` and depcruise have an input.

### 4.2 `packages/errors` (pure; importable from `domain/`)
- `catalog.yaml` is the single source (modules.md §10: "Error code catalog as one YAML file;
  constants generated per language"). Entry: `code`, `http_status?`, `jsonrpc_code?`,
  `retryable?`, `description`.
- `scripts/generate.ts` validates the catalog strictly and writes
  `src/generated/codes.ts` (const object + `ErrorCode` union). Run by turbo `generate`.
  Generated output is not committed (same as `packages/proto/gen/`, Q5).
- `VetofluxError extends Error`: `code: ErrorCode`, `message`, `ruleId: string | null`,
  `requestId`, `retryable`, optional `cause`. `toJSON()` returns exactly the documented shape;
  never the `cause` or stack. `isVetofluxError(x: unknown)` type guard.
- Invariant: zero runtime npm dependencies (it is imported by domain code, which
  `.dependency-cruiser.cjs` keeps pure). `yaml` is a devDependency used only by the generator.

### 4.3 `packages/config` (used only from composition roots)
- `loadConfig(schema, env)`: `env` is a required argument; main passes `process.env`. No module
  reads `process.env` on its own, so tests never depend on the machine's environment.
- Field kinds: `string`, `int` (with min/max), `bool` (exactly `"true"`/`"false"`), `enum`,
  `url` (allowed protocols listed), `secret`. Empty string counts as missing.
- No defaults for `secret` fields. Other defaults must be explicit in the schema.
- Collects every problem, then throws one `ConfigError` listing variable names and the rule each
  broke, never the values.
- Returns a deep-frozen object containing only schema keys.
- `Secret` wrapper: `reveal()` returns the value; `toString`, `toJSON` and
  `util.inspect.custom` return `"[redacted]"`, so an accidental log or `JSON.stringify` cannot
  leak it.
- Schema library: Q8.

### 4.4 `packages/logger`
- `createLogger({ service, level })` wraps pino. Base fields: `time`, `level`, `service`;
  `logger.child({ request_id, workspace_id, agent_id, trace_id })` for the rest (modules.md §9
  field list).
- Fixed redact paths with censor `"[redacted]"`: `req.headers.authorization`,
  `req.headers.cookie`, `req.headers["x-vf-service-token"]`, `password`, `token`, `api_key`,
  `secret`, `args`, `arguments`, `prompt`, `messages`, the same keys one level down (`*.key`).
  Callers cannot remove paths.
- An unknown level throws at creation.
- Key-path redaction only. Value-pattern scanning (`vf_live_`, `sk-`, PAN) is Q20.

### 4.5 Layer checks
- TS: root script `depcruise` = `depcruise apps packages --config .dependency-cruiser.cjs`.
  The existing config is used unchanged. One possible addition, for the user to decide in review:
  a rule that `packages/errors` imports nothing from npm.
- Python: each service's `pyproject.toml` gets the contracts from
  `docs/architecture/importlinter-policy-engine.toml` (insights adapted, Q12).

### 4.6 Proto and codegen
- One root `buf.yaml` (v2) listing modules `packages/proto/proto` and `packages/events/proto`;
  `buf lint` with the `STANDARD` rules, so every enum has `0 = *_UNSPECIFIED` (events.txt:
  "Every enum keeps 0 = UNSPECIFIED").
- `buf.gen.yaml`: TypeScript output to `packages/<pkg>/gen/ts`, plugin per Q3. Python output per
  Q4.
- turbo `generate` runs `buf generate` and the errors generator. `typecheck`, `lint` and `test`
  depend on it, so stale or missing generated code fails the build instead of being used.

### 4.7 Compose
- Images pinned to exact versions, never `latest` (Q13 for which versions).
- All ports published on `127.0.0.1` only.
- Every credential comes from `.env` through `${VAR:?missing}`, so Compose refuses to start
  without it. `.env.example` lists names with obviously fake local values (Q15).
- Health checks: Postgres `pg_isready`; Redis `redis-cli -a … ping` (password required);
  Redpanda/Kafka `rpk cluster health` (Q13); ClickHouse `clickhouse-client --query "SELECT 1"`
  with user and password (default user without a password is disabled).
- Kafka topic auto-create OFF, so a mistyped topic name fails loudly instead of creating a stray
  topic.
- Named volumes for data; `docker compose down -v` resets.

### 4.8 CI (`.github/workflows/ci.yml`)
- Trigger: `pull_request` to `main` (never `pull_request_target`). `permissions: contents: read`.
  Concurrency cancels older runs of the same PR.
- Every third-party action pinned to a full commit SHA, with the version in a comment.
- Jobs: **node**: setup pnpm (version from `packageManager`), Node 22,
  `pnpm install --frozen-lockfile`, `pnpm buf lint`, `pnpm turbo run generate typecheck lint test`,
  `pnpm depcruise`. **python** (matrix: policy-engine, insights): setup-uv,
  `uv sync --locked`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy .`,
  `uv run pytest` (Q6), `uv run lint-imports`. **secrets**: gitleaks over the PR's commits
  (Q16 for how).
- No secrets are used by CI. Turbo remote cache stays off.

## 5. Step list (one commit each)

Commit message format: `<area>: <what> (spec: monorepo-skeleton)`.
**[HRZ]** marks a step that touches a human-review zone (CLAUDE.md).
**[DEP]** marks a step that adds dependencies; nothing is installed until the user approves §8.

1. **repo: root toolchain** [DEP]. Adds `package.json`, `pnpm-workspace.yaml`, `turbo.json`,
   `tsconfig.base.json`, ESLint, Prettier, `.node-version`, `.editorconfig` and `.gitignore`
   additions (`packages/*/gen/`, `packages/errors/src/generated/`). No workspaces yet.
2. **errors: catalog and generator** [DEP: yaml]. `catalog.yaml` (codes from §3.2 only), the
   validating generator, the turbo `generate` task, and generator tests.
3. **errors: VetofluxError**. The error class, `toJSON`, the type guard, and tests.
4. **config: fail-closed env loader**. `loadConfig`, the field kinds, `Secret`, `ConfigError`,
   and tests (coverage gate 85%).
5. **logger: pino with fixed redaction** [DEP: pino]. `createLogger`, the redact paths, and tests.
6. **apps: S1, S3, S5 folders and depcruise** [HRZ: `apps/audit-ledger`]. Layer folders, placeholder
   composition roots, package.json (`typecheck`, `lint`), and the root `depcruise` script.
7. **apps: S4 and dashboard placeholders**. `apps/control-plane/src/modules/` and `main.ts`, plus
   `apps/dashboard` with package.json and tsconfig only.
8. **python: uv workspace and policy-engine skeleton** [DEP] [HRZ: `apps/policy-engine`]. Root
   uv workspace, service `pyproject.toml` (ruff, mypy strict, pytest, import-linter contracts),
   and the layer packages.
9. **python: insights skeleton**. The same for S6, with the adapted import-linter layers (Q12).
10. **contracts: buf workspace and first proto** [DEP] [HRZ: `*.proto`]. `buf.yaml`,
    `buf.gen.yaml`, the proto(s) per Q2, `packages/proto` and `packages/events` package.json, the
    `generate` wiring, and `buf lint` clean.
11. **infra: local data stack**. `docker-compose.yml`, `docker/postgres/init/01-databases.sql`
    (recommend user review: it creates databases and possibly logins), and the `.env.example`
    contents listed for the user (Q15).
12. **ci: pull request workflow** (recommend user review: supply chain). `.github/workflows/ci.yml`.
13. Not a commit: `/review`, then `/ship-check`, then open the PR (CURRENT.md last line).

## 6. Verification per step

Run from the repo root unless noted. "Paste the result" applies to every command (CLAUDE.md rule 4).

| Step | Checks that must pass | Negative check (must FAIL, then revert, never committed) |
|---|---|---|
| 1 | `pnpm install` (lockfile created by pnpm, not edited by hand); `pnpm turbo run typecheck lint test` exits 0; `pnpm exec prettier --check .`; `pnpm exec eslint .` | A scratch `.ts` file with `any` fails `eslint` |
| 2 | `pnpm turbo run generate typecheck lint test --filter=@vetoflux/errors`; `git status` shows no generated file staged | A duplicate code in `catalog.yaml` makes `generate` exit non-zero |
| 3 | `pnpm turbo run typecheck lint test --filter=@vetoflux/errors` with coverage ≥ 70% | — |
| 4 | `pnpm turbo run typecheck lint test --filter=@vetoflux/config` with coverage ≥ 85% | — |
| 5 | `pnpm turbo run typecheck lint test --filter=@vetoflux/logger` with coverage ≥ 70% | A `console.log` in logger src fails lint |
| 6 | `pnpm turbo run typecheck lint`; `pnpm depcruise` reports 0 violations | `apps/edge-gateway/src/domain/x.ts` importing `../infrastructure/y` makes `pnpm depcruise` fail with `domain-is-pure` |
| 7 | `pnpm turbo run typecheck lint`; `pnpm depcruise` | — |
| 8 | `cd apps/policy-engine && uv sync && uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run lint-imports` (+ `uv run pytest` per Q6) | `domain/x.py` doing `import policy_engine.adapters` fails `lint-imports` |
| 9 | Same as 8 in `apps/insights` | `insights.domain` importing `fastapi` fails `lint-imports` |
| 10 | `pnpm buf lint`; `pnpm buf generate`; `pnpm turbo run generate typecheck`; generated files are ignored by git | An enum without a `*_UNSPECIFIED = 0` value fails `buf lint` |
| 11 | `docker compose config` shows every published port as `127.0.0.1:…`; `docker compose up -d --wait` exits 0; `docker compose ps` shows all `healthy`; the 4 Postgres databases and ClickHouse `vf_insights` exist | With `.env` missing a password, `docker compose config` fails; `redis-cli ping` without a password gets `NOAUTH`; ClickHouse query without credentials is rejected; producing to an unknown topic fails |
| 12 | Workflow green on the PR; `gitleaks detect --no-banner` locally clean | `gitleaks dir <scratch dir>` with a fake key pattern reports a finding (run locally, never committed or pushed) |

Final gate (step 13): `pnpm turbo run generate typecheck lint test`, `pnpm depcruise`, both Python
services' ruff/mypy/pytest/lint-imports, `gitleaks detect --no-banner`,
`semgrep --config auto --error` on changed files.

If `lint-imports` reports that a forbidden external module (for example `onnxruntime`) is "not in
the graph" because it is not installed yet: stop and ask. Do not delete it from the contract.

## 7. Human-review zones touched

| Step | Zone (CLAUDE.md) | Why |
|---|---|---|
| 6 | `apps/audit-ledger` | Whole app is a zone; only empty folders and placeholders |
| 8 | `apps/policy-engine` | Whole app is a zone; pyproject and import-linter contracts |
| 10 | any `*.proto` | First contract file; sets package naming and field numbers |
| 11 | not listed; recommended | Postgres init SQL creates databases (and logins if Q14 says so) |
| 12 | not listed; recommended | CI workflow is a supply-chain surface (actions, permissions) |

Not touched: `packages/crypto`, `packages/auth`, `apps/control-plane/src/auth`,
`apps/edge-gateway/src/verdict`, any `migrations/`.

## 8. New dependencies (each needs user approval)

Maintenance status is as known at planning time. Check npm/PyPI release dates before approving.

| Dependency | Where | Why | Maintenance |
|---|---|---|---|
| `turbo` | root dev | Task runner and cache named in CURRENT.md | Vercel; active, frequent releases |
| `typescript` | root dev | Type checking | Microsoft; active |
| `@types/node` | root dev | Node 22 types | DefinitelyTyped; active |
| `eslint`, `@eslint/js` | root dev | Lint; `format-lint.sh` already calls `eslint` | OpenJS; active (v9 flat config) |
| `typescript-eslint` | root dev | TS rules: no `any`, no non-null `!` | Active |
| `prettier` | root dev | Formatting; `format-lint.sh` already calls it | Active |
| `vitest`, `@vitest/coverage-v8` | root dev | Test runner named in `.claude/rules/typescript.md`; coverage gates | Active |
| `dependency-cruiser` | root dev | `pnpm depcruise`; config already in repo | Single main maintainer; active for years |
| `@bufbuild/buf` | root dev | Ships the buf CLI through npm, so `pnpm buf generate` works with no system install | Buf Technologies; active |
| `ts-proto` **or** `@bufbuild/protoc-gen-es` | root dev | TS codegen plugin (Q3) | Both active; ts-proto community-led, protobuf-es by Buf |
| `@bufbuild/protobuf` | `packages/events` | Runtime needed by generated TS code (both plugin choices in their current majors) | Buf; active |
| `yaml` | `packages/errors` dev | Parse `catalog.yaml` in the generator | Active; no runtime deps |
| `pino` | `packages/logger` | Logger named in modules.md §9; built-in redaction | Active |
| config schema lib (if any) | `packages/config` | Q8; recommended: none | — |
| `ruff`, `mypy`, `pytest`, `pytest-cov`, `import-linter` | each Python service, dev group | Commands in CLAUDE.md and `.claude/rules/python.md` | Ruff by Astral, active; mypy and pytest active; import-linter single main maintainer, active |
| GitHub Actions: `actions/checkout`, `actions/setup-node`, `pnpm/action-setup`, `astral-sh/setup-uv` | CI | Install toolchains | Official or vendor-maintained; pinned by SHA |
| gitleaks (binary or action) | CI | Secret scan named in CURRENT.md | Active (Q16) |
| Docker images: Postgres, Redis/Valkey, Redpanda/Kafka, ClickHouse | Compose | Local stack | Official images; versions per Q13 |

pnpm 10 blocks dependency install scripts by default. `onlyBuiltDependencies` should list only
packages that truly need one (likely `esbuild`, which Vitest pulls in through Vite). Confirm each
entry at install time.

## 9. Threat notes

| What could go wrong | Defence in this task |
|---|---|
| A service starts with a missing or malformed security setting and silently uses a default (fail-open) | `loadConfig` has no defaults for secrets, rejects empty and malformed values, and throws before anything listens. Tests come first. |
| A config error message or stack trace prints a secret value | `ConfigError` lists names only; a test plants a value and asserts it never appears in the message or stack |
| A secret object is logged or serialised by accident | `Secret` redacts in `toString`/`toJSON`/`inspect`; logger redact paths cover auth headers, tokens, passwords, tool args and prompts |
| Key-path redaction misses a secret under an unexpected key | Known gap, recorded here. Second line: value-pattern scan (Q20), the PII-in-logs test (week 4), and the collector redaction (HLD) |
| A wrong-way import sneaks business logic into adapters or I/O into domain | depcruise and import-linter run in CI; negative checks prove the rules bite. Note: `.dependency-cruiser.cjs` excludes `/test/` and `/generated/` paths, and non-literal dynamic `import()` is invisible to it. Reviewers watch for both. |
| Domain code depends on a heavy package through `@vetoflux/errors` | `packages/errors` has zero runtime dependencies (asserted by a test on its package.json) |
| Stale or tampered generated code | Generated code is not committed; CI regenerates from `.proto`/YAML every run and typecheck depends on it |
| A proto enum's default value is read as a real value (for example, a future verdict enum defaulting to ALLOW) | `buf lint` requires `0 = *_UNSPECIFIED`. Recorded for S1/S2 specs: UNSPECIFIED and unknown verdicts must mean BLOCK |
| Malicious or compromised dependency or install script | Every dependency approved by the user; frozen lockfile in CI (`--frozen-lockfile`, `uv sync --locked`); pnpm install-script allow-list; lockfiles are written only by the tools (protect-files.sh) |
| Compromised CI action or token abuse | Actions pinned by SHA; `permissions: contents: read`; `pull_request` only, never `pull_request_target`; no secrets in CI; no turbo remote cache |
| Secrets committed to the repo | `.env` git-ignored; `.env.example` has fake values only; gitleaks on every PR and in `/ship-check` |
| Local databases reachable from the LAN or Wi-Fi | Ports bound to `127.0.0.1`; Redis and ClickHouse require passwords; ClickHouse default user without a password is not used |
| A mistyped topic name creates a stray topic that consumers never read (lost audit events) | Topic auto-create off in Compose; topics are created explicitly later |

## 10. Failure behaviour

| Situation | Behaviour |
|---|---|
| Required env var missing, empty or malformed | `loadConfig` throws `ConfigError` (names only); the composition root lets it crash; the process exits non-zero before opening any port |
| Unknown log level | `createLogger` throws at startup |
| Invalid `catalog.yaml` (duplicate, bad name, bad status, unknown field) | Generator exits non-zero, so `generate` fails, and so typecheck, test and CI fail. There is no partial output. |
| `buf generate` fails (bad proto, plugin missing, network if remote plugins) | `generate` fails, so typecheck fails. The build never falls back to old generated files. |
| Compose secret missing in `.env` | `${VAR:?}` makes Compose refuse to start |
| A data service never becomes healthy | `docker compose up --wait` exits non-zero |
| Any CI job fails | The PR is red. Making the check required on `main` is Q16. |

## 11. Test list (unhappy paths first)

### `packages/config` (`load-config.test.ts`, `secret.test.ts`)
1. `throws ConfigError when a required variable is missing`
2. `treats an empty string as missing`
3. `reports every invalid variable, not only the first`
4. `never includes a variable's value in the error message or stack`
5. `rejects an int field with trailing text ("12abc"), a float ("1.5"), exponent ("1e3") or out-of-range value`
6. `rejects a bool field that is not exactly "true" or "false" ("yes", "1", "TRUE")`
7. `rejects an enum field with a value outside the list`
8. `rejects a url field with a disallowed protocol or an unparsable value`
9. `has no default for a secret field even if the schema tries to set one` (schema-construction error)
10. `does not copy variables that are not in the schema`
11. `returns a deep-frozen object; mutation throws`
12. `Secret renders as [redacted] in String(), JSON.stringify and util.inspect`
13. `Secret.reveal returns the raw value`
14. `returns typed values when every variable is valid`

### `packages/errors` (`generate.test.ts`, `vetoflux-error.test.ts`)
1. `generator fails on a duplicate code`
2. `generator fails on a code not matching ^VF_[A-Z0-9_]+$`
3. `generator fails on a duplicate JSON-RPC code`
4. `generator fails on a JSON-RPC code outside -32099..-32000`
5. `generator fails on an HTTP status outside 400..599`
6. `generator fails on an unknown field in an entry`
7. `toJSON returns exactly code, message, rule_id, request_id, retryable`
8. `toJSON never includes the cause or the stack`
9. `rule_id is null when not given`
10. `isVetofluxError returns false for plain Error, strings and null`
11. `catalog maps VF_APPROVAL_PENDING to JSON-RPC -32002` (CLAUDE.md: "held = -32002 + approval_id")
12. `catalog maps every MCP decision code -32001..-32008 as in api.md`
13. `package has no runtime dependencies`

### `packages/logger` (`create-logger.test.ts`)
1. `throws on an unknown log level`
2. `redacts the authorization header`
3. `redacts cookie and x-vf-service-token headers`
4. `redacts password, token, api_key and secret at the top level and one level down`
5. `redacts tool arguments and prompts (args, arguments, prompt, messages)`
6. `caller options cannot remove the built-in redact paths`
7. `every line has time, level and service`
8. `child logger adds request_id, workspace_id, agent_id and trace_id`

### Layer and infra checks
These are the negative checks in §6. They run by hand at each step and are recorded in the PR
description, not committed.

## 12. Open questions

1. **Where do .proto files live?** The docs disagree. CURRENT.md and `.gitignore` say
   `packages/proto`. events.txt says `packages/events/proto/vetoflux/events/v1/`. modules.md §10
   lists separate `proto` (gRPC) and `events` (Kafka) packages. api.md says
   `packages/contracts/proto` and `packages/contracts/asyncapi/`. Recommendation:
   `packages/proto` for gRPC and `packages/events` for Kafka under one root `buf.yaml` v2
   workspace, then fix api.md when the doc is next re-exported. Which do you want?
2. **What proto content lands today?** The repo docs fully define only `EventEnvelope`. The
   request and response fields for `policy_engine.proto` and `approvals.proto` live in Postman
   Spec Hub, not in `docs/plan/`. Options: (a) `EventEnvelope` only, without the `payload` oneof
   (recommended); (b) you export the Spec Hub protos into `docs/plan/` first and we add them
   today; (c) tooling only with no `.proto` (then `buf generate` has nothing to prove).
   **2b:** events.txt gives `trace_id, span_id` a single row numbered 8. Which numbers should
   they get (for example 8 and 9 with `correlation_id`/`causation_id` moved, or `span_id` = 11)?
   Field numbers are permanent within v1.
3. **TS codegen plugin:** `ts-proto` generates `@grpc/grpc-js` service stubs (modules.md names
   `@grpc/grpc-js`). `@bufbuild/protoc-gen-es` (protobuf-es v2) has no grpc-js stubs and pairs
   with Connect. Recommendation: ts-proto. Which one?
4. **Python codegen:** now or with S2 (week 2)? If now: buf remote plugins (need network to
   buf.build and are rate-limited without a token) or local plugins via `grpcio-tools`?
   Recommendation: defer to the S2 spec.
5. **Generated code is not committed:** proto `gen/` is already ignored. Is it OK to also ignore
   `packages/errors/src/generated/` and regenerate in turbo/CI?
6. **Empty skeleton and tests:** Vitest and pytest exit non-zero with no tests, and
   `--passWithNoTests` is blocked by `bash-guard.sh`. Recommendation: apps get no `test` script
   (TS) and CI skips pytest for a service with no `tests/*.py` until its first use case lands,
   while packages with behaviour have real tests now. Does that count as "skipping a test" under
   CLAUDE.md rule 5, or do you prefer a minimal real test per app?
7. **Internal packages:** should they be consumed as TypeScript source (no build step;
   recommended for now) or compiled to `dist/`? How apps are built to run (tsc, tsup, Node type
   stripping) would then be decided in each service's first task.
8. **Config validation library:** hand-written field kinds with no dependency (recommended:
   small and easy to read), `zod`, or TypeBox + Ajv (matches Fastify JSON Schema)?
9. **Error catalog:** OK to add `yaml` as a devDependency? Are `http_status` and `retryable`
   optional where api.md is silent (for example `VF_LOOP_DETECTED`, `VF_TOOL_HELD` over HTTP)?
   Should today's catalog hold only the §3.2 codes?
10. **Python shared packages** (config, logger with structlog, errors constants): build them on
    Day 1, or with S2 in week 2? Recommendation: week 2.
11. **uv layout:** one root uv workspace (single `uv.lock`; `format-lint.sh` runs `uv run ruff`
    from the repo root, which needs a root project), or independent per-service projects?
    Recommendation: root workspace.
12. **S6 import-linter layers:** S6 has three composition roots (`main_api`, `main_ingester`,
    `main_worker`), so the template's `"insights.main"` layer does not exist. Proposal: top layer
    `"insights.main_api | insights.main_ingester | insights.main_worker"`. OK?
13. **Compose contents and versions:** CURRENT.md says Kafka; HLD, modules.md and events.txt say
    "Locally, Redpanda runs as a single container." Use Redpanda? Add MinIO now (the HLD local
    environment lists it) or with S5 in week 4? Which image versions: a Postgres major matching
    Aurora, and Valkey or Redis OSS (HLD: "ElastiCache (Valkey/Redis OSS)")?
14. **Postgres init:** create only the four databases now (recommended), or also the
    per-service logins (`s4_app`, `s3_app`, `s5_writer`, `s5_reader`, `s6_app`, `*_migrator`)?
    Least-privilege grants depend on tables that don't exist yet, so logins fit better with each
    service's first migration.
15. **`.env.example` is blocked:** `protect-files.sh` matches `.env.*`, which includes
    `.env.example`. Will you write `.env.example` by hand from the variable list in step 11, or
    allow `.env.example` in the hook (your change to make; not part of this task)?
16. **CI details:** run gitleaks as a pinned binary with a checksum check (recommended), or use
    `gitleaks-action` (needs a free license key if the repo is ever owned by an org)? Also run
    semgrep in CI (today it runs only in `/ship-check`)? After the first green run, will you make
    the CI check required on `main` (START-HERE.md set `required_status_checks: null`)?
17. **Review-zone path mismatch:** CLAUDE.md lists `apps/control-plane/src/auth`, but
    `service-layouts.md` puts sign-in under `apps/control-plane/src/modules/identity/`. Should
    the zone become `modules/identity` before Day 2? This task creates neither folder.
18. **Coverage for `packages/config`:** testing.md requires 70% for it. This spec sets 85%
    because config guards fail-closed startup. Keep that?
19. **Doc reference:** `.claude/rules/database.md` points to `docs/plan/db-design.md`, which does
    not exist (the files are in `docs/plan/db/`). Fix it in a separate docs commit?
20. **Logger value scanning:** add pattern redaction (`vf_live_…`, `sk-…`, PAN, Aadhaar) to the
    logger stub now, or leave it for the PII-in-logs work in week 4? Recommendation: week 4, with
    key-path redaction now.

### Answers (2 Dec 2026, before step 6)
- **Q1:** `packages/proto` (gRPC) and `packages/events` (Kafka) under one root `buf.yaml` v2.
- **Q2:** (a) `EventEnvelope` only, without the `payload` oneof. **2b:** `trace_id` keeps 8;
  `span_id` takes the next free number after the last envelope field. Nothing else moves.
- **Q3:** ts-proto.
- **Q6:** apps get no `test` script (TS) until their first use case; CI skips pytest for a
  service with no `tests/*.py`. Packages with behaviour keep real tests.
- **Q13:** Apache Kafka in KRaft mode (official `apache/kafka` image), not Redpanda. MinIO waits
  for S5 in week 4. Redis OSS 7.2 and Postgres 16, exact tags pinned in step 11.

### Answers (2 Dec 2026, before step 8)
- **Q11:** independent uv project per service (own `pyproject.toml` and `uv.lock`), no root
  `pyproject.toml`. §4.1's root uv workspace line no longer applies.
- **§8 Python deps approved:** ruff 0.17.6, mypy 2.4.1, pytest 9.2.0, pytest-cov 7.1.0,
  import-linter 2.17 (dev group). Also approved: build backend `uv_build>=0.13.12,<0.14`, which
  installs the `src/` package so `uv run lint-imports` can import it.

### Answers (2 Dec 2026, before step 9)
- **Q12:** top layer `insights.main_api | insights.main_ingester | insights.main_worker`
  (independent siblings: no composition root imports another).
- **Insights deps approved:** the same pins as S2, in its own `uv.lock`.

### Answers (2 Dec 2026, before step 10)
- **Q4:** Python codegen waits for the S2 spec; `buf.gen.yaml` has TypeScript output only.
- **§8 deps approved:** `@bufbuild/buf` 1.75.0 and `ts-proto` 2.23.11 (root dev),
  `@bufbuild/protobuf` 2.17.0 (`packages/events`). `@bufbuild/buf`'s postinstall script is
  denied (`allowBuilds: false` in `pnpm-workspace.yaml`): the CLI works without it.
- **Deviation from §4.6:** `buf.yaml` lists only `packages/events/proto` today. buf rejects a
  module with no `.proto` files, so `packages/proto/proto` joins with its first gRPC proto (S2).

### Answers (2 Dec 2026, before step 11)
- **Q14:** the init script creates the four databases only (and revokes PUBLIC's default
  CONNECT); logins and grants arrive with each service's first migration.
- **Q15:** loosen the hooks so `.env.example` (exact name only) is allowed. Note: the
  `Read(./.env.*)` deny rule in `.claude/settings.json` still blocks Claude from reading it;
  the user adds the variable lines.
- **Images (tag + sha256 digest):** postgres 16.16-alpine, redis 7.2.17-alpine, apache/kafka
  4.4.0 (KRaft), clickhouse-server 26.8.52.10-alpine (26.8 LTS).
- **Postgres host port:** `${POSTGRES_PORT:-5432}`, because a local Windows Postgres may already
  hold 5432. A port default is not a credential.

### Answers (2 Dec 2026, before step 12)
- **Q16:** gitleaks 8.30.1 as a binary checked against a SHA-256 in the workflow (no action, no
  licence key), scanning only the PR's commits with `--redact`. semgrep stays in `/ship-check`
  for now. The user will make the CI checks required on `main` after the first green run.
- **Action versions:** checkout v7.0.1, pnpm/action-setup v6.1.1, setup-node v7.1.0,
  setup-uv v10.4.0 (uv 0.13.10), each pinned by SHA. setup-node v7.2.0 and setup-uv v10.4.1
  were one and two days old, so the previous releases were chosen.

### Recorded after /review (3 Dec 2026): steps 1–5 and deviations
As built in steps 1–5 (see those commits):
- **Q5:** generated code is not committed: `packages/*/gen/` and
  `packages/errors/src/generated/` are git-ignored and rebuilt by `turbo run generate` (CI too).
- **Q8:** hand-written field kinds in `packages/config`, no validation dependency.
- **Q9:** `yaml` added as a devDependency of `packages/errors`; the catalog holds only the §3.2
  codes with the fields api.md states. `VF_RATE_LIMITED` and `VF_APPROVAL_PENDING` are
  `retryable: true`, because api.md tells clients to retry both (decided 3 Dec, user delegated;
  review finding #25). Other unstated `retryable` values stay unset and serialise as false.
- **Q18:** `packages/config` keeps the 85% coverage gate.
- **Q20:** key-path redaction now; value-pattern scanning waits for the week-4 PII work.
- **Q7 (decided 3 Dec, user delegated):** packages are used as TypeScript source, no build
  step: `"exports": { ".": "./src/index.ts" }` in errors, config and logger, and depcruise
  follows `exports` so layer rules see the real target. Checked with a throwaway S1 domain file:
  `tsc` and Node resolve `@vetoflux/errors`, depcruise allows it, and it rejects
  `@vetoflux/logger` and `@vetoflux/config` from `domain/`. How each app is built to run is
  decided in its first task.
- **pnpm 12:** build scripts are opt-in through `allowBuilds` in `pnpm-workspace.yaml`.
- **Kafka health check:** `kafka-topics.sh --list` against the broker.
- **§2 "no hook changes":** broken on purpose by Q15 (the `.env.example` exception, made by the
  user's decision).

Review fixes applied on this branch (finding numbers from the 3 Dec /review):
- #1 child loggers can no longer drop the built-in redaction.
- #3 `field.url` rejects a username or password.
- #5/#23 root `/gen/` is git-ignored and `buf.gen.yaml` has `clean: true`.
- #6/#7/#13 pytest collects only `test_*.py` (same as CI), CI fails if `tests/` is missing,
  coverage gates 85% (S2) and 70% (S6), ruff allows `assert` in tests, `uv_build==0.13.12`.
- #14/#15 gitleaks ignores `gitleaks:allow`, takes its allowlist files from the base branch,
  and scans changes inside merge commits.
- #20 `engines.node` `^22.18.0` (type stripping); #21 ESLint ignores `.venv`;
  #22 the generic turbo `generate` is uncached and the errors package has its own entry;
  #24 Postgres health check over TCP.
Deferred: #2 (deep redaction, with the week-4 PII work), #10–#12, #17, #26.
