# Vetoflux — Module & Microservices Plan

2026-11-12 · <span atom="mention" principal="u_5m1UOdo4cnhTsl6TKHyQ4w">@u_5m1UOdo4cnhTsl6TKHyQ4w</span>

Vetoflux is planned as 12 product modules, delivered by 6 services that share Kafka for events and Redis for live state.

## 1. Modules and features

Twelve modules cover the product: four set things up, four run on every agent call, three keep records, and one is the UI. A module is a unit of product responsibility; section 4 maps modules onto services.

| \#  | Module               | Responsibility                                                                  | Features                                                                                                                                                                                                                                                             |
|-----|----------------------|---------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| M1  | Identity & Access    | Who is allowed to do what, for people and agents                                | Sign-up and login; workspaces (tenants); team invites; roles (owner, admin, approver, viewer); agent keys (create, rotate, revoke; scope comes from the agent's grants)                                                                                              |
| M2  | Upstreams & Secrets  | Connecting to the customer's tools and LLMs, and keeping their credentials safe | Add MCP servers (remote URL or local via wrapper); add LLM provider keys; envelope encryption; credential injected only when a call is forwarded; key rotation                                                                                                       |
| M3  | Tool Registry        | Knowing every tool an agent can call, and noticing when one changes             | Tool discovery from each server; labels (reads private data, reads untrusted text, sends data out, writes); auto-suggested labels; description fingerprints; alerts on change; new and changed tools held until reviewed; admins can turn a tool off for every agent |
| M4  | Policy               | Writing, testing and publishing rules                                           | Rule editor (CEL expressions); templates (SQL safety, refund limits, PII); per-agent and per-tool rules; versioning and rollback; compile and publish to the live path; dry-run on a sample call                                                                     |
| M5  | Traffic Proxy        | Carrying every call between agent and tool or LLM                               | MCP proxy over HTTP and streaming; local stdio wrapper (`@vetoflux/wrap`); OpenAI-compatible LLM proxy with streaming; session header handling; hold-and-resume for approvals                                                                                        |
| M6  | Inspection           | Deciding whether a call is safe                                                 | SQL statement analysis; argument rules; PII detection (patterns + checksums for PAN, Aadhaar, cards, emails, phones); secret detection; injection defense (session read tracking, untrusted-text wrapping)                                                           |
| M7  | Spend & Loop Control | Stopping runaway cost                                                           | Budgets per agent, end user and workspace; reserve-then-settle spend checks; repeat-call and error-loop breakers; context-growth alert; rate limits                                                                                                                  |
| M8  | Human Approvals      | Letting a person decide on risky calls                                          | Slack cards with Approve/Reject; approval rules (who can approve what); 2-minute hold then pending ticket; reminders and expiry; webhook and email channels later                                                                                                    |
| M9  | Audit Ledger         | A record of every decision that cannot be quietly changed                       | Ordered per-workspace event log; hash chain; daily signed checkpoint stored outside the database; integrity check; export for audits                                                                                                                                 |
| M10 | Insights & Alerts    | Showing what happened and flagging problems                                     | Live call feed; cost per agent and day; blocked-attack counts; alert rules (bursts of blocks, tool changes, budget near limit) to Slack                                                                                                                              |
| M11 | Policy Replay        | Testing a rule against real past traffic before it goes live                    | Pick a time range; run the draft rule over recorded calls; show what would change (newly blocked, newly held, newly allowed, unchanged, not comparable)                                                                                                              |
| M12 | Dashboard            | The web app that brings it all together                                         | Onboarding wizard; screens for M1–M11; search; settings                                                                                                                                                                                                              |

**Developer kit** (not a module, but shipped alongside): the stdio wrapper, an optional SDK that adds the session header, sample agents and integration docs.

## 2. Module dependencies

Dependencies run one way: setup modules feed the live path, and the live path feeds the records. Nothing on the live path waits on a record module.

<figure data-embed="node/485fa807-6521">

<figcaption>Module dependencies · 3 layers + dashboard</figcaption>
</figure>

This sets the build order: M1 → M2 → M3 → M4, then M5 with M6, then M8 and M7, then M9 and M10; M11 comes last because it needs weeks of recorded traffic. M5 Traffic Proxy is the hub: it reads the setup modules' config and calls M6, M7 and M8 on every request.

## 3. MVP priorities

The MVP (P0) is exactly what the core demo needs: an agent is stopped, a human approves in Slack, and the record cannot be edited. On 24 Nov 2026 the former P1 items (stdio wrapper, LLM proxy, PII masking, budgets, signed checkpoints, cost and alerts) and audit export moved into v1, so v1 also completes the security story. P2 adds the features that set Vetoflux apart.

| Feature                                       | Module | Priority                                                           | Why this priority                                                                                                                                               |
|-----------------------------------------------|--------|--------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Workspaces, login, roles                      | M1     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Everything is scoped to a workspace                                                                                                                             |
| Agent keys with scope and revoke              | M1     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Agents never see real credentials                                                                                                                               |
| Remote MCP servers with encrypted credentials | M2     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Nothing to protect without an upstream                                                                                                                          |
| Tool discovery, labels, fingerprints          | M3     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Rules and injection defense need labels                                                                                                                         |
| Rule editor, templates, versioning, publish   | M4     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | The core control                                                                                                                                                |
| MCP proxy with hold-and-resume                | M5     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | The live path itself                                                                                                                                            |
| SQL statement analysis                        | M6     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Stops the database-wipe scenario                                                                                                                                |
| Argument rules (amount limits)                | M6     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Stops the refund scenario                                                                                                                                       |
| Session read tracking                         | M6     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Stops the ticket-leak scenario                                                                                                                                  |
| Repeat-call and error-loop breakers           | M7     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Cheap to build, high demo value                                                                                                                                 |
| Slack approvals with 2-minute hold            | M8     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | The signature feature                                                                                                                                           |
| Hash-chained audit log + integrity check      | M9     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Proof that every decision is recorded                                                                                                                           |
| Live call feed                                | M10    | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Makes the demo visible                                                                                                                                          |
| Core dashboard screens                        | M12    | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Setup without editing config files                                                                                                                              |
| Local stdio wrapper                           | M5     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Covers local and private servers; moved into v1 on 24 Nov 2026                                                                                                  |
| OpenAI-compatible LLM proxy with streaming    | M5     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Needed before PII masking; moved into v1 on 24 Nov 2026                                                                                                         |
| PII masking with placeholders                 | M6     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Opens compliance-driven buyers; moved into v1 on 24 Nov 2026                                                                                                    |
| Budgets with reserve-then-settle              | M7     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Needs the LLM proxy to know token costs; moved into v1 with it on 24 Nov 2026                                                                                   |
| Daily signed checkpoints outside the database | M9     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Closes the "admin rewrites the chain" gap; moved into v1 on 24 Nov 2026                                                                                         |
| Cost per agent and alert rules                | M10    | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Turns events into decisions; moved into v1 on 24 Nov 2026                                                                                                       |
| New and changed tools held until reviewed     | M3     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Full rug-pull defense; moved to MVP on 19 Nov 2026 because tool poisoning is the risk buyers ask about first and fingerprints are already P0                    |
| Policy replay                                 | M11    | <span atom="enum" enum="d910f7a8-4e39" index="2">P2 · Later</span> | Standout feature; needs weeks of recorded traffic                                                                                                               |
| Audit export                                  | M9     | <span atom="enum" enum="d910f7a8-4e39" index="0">P0 · MVP</span>   | Wanted by audit-driven buyers; moved into v1 on 24 Nov 2026 because the Audit pages and API already include it and the integrity check runs before every export |
| Email and webhook approvals                   | M8     | <span atom="enum" enum="d910f7a8-4e39" index="2">P2 · Later</span> | Slack covers the first users                                                                                                                                    |
| Native Anthropic and Gemini APIs              | M5     | <span atom="enum" enum="d910f7a8-4e39" index="2">P2 · Later</span> | OpenAI-compatible covers most SDKs                                                                                                                              |
| Name and address detection model              | M6     | <span atom="enum" enum="d910f7a8-4e39" index="2">P2 · Later</span> | Patterns cover the highest-value IDs first                                                                                                                      |
| Self-hosted gateway package                   | M5     | <span atom="enum" enum="d910f7a8-4e39" index="2">P2 · Later</span> | Needed for serious fintech pilots                                                                                                                               |

## 4. Services

Six services, split by workload and trust: two on the live path, one for slow human decisions, one for admin, two reading the event stream. They use two languages, TypeScript on Node.js and Python, each picked for its workload, in one monorepo (see Languages and storage below).

| Service                           | Scope                                                                                                                                                            | Modules            | Language   | Storage                     | Scales on                    | In MVP                                   |
|-----------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------|------------|-----------------------------|------------------------------|------------------------------------------|
| **S1 Edge Gateway**               | Receives every agent call, checks key, budget and loops, asks S2 for a verdict, then forwards, blocks or holds. Owns the PII placeholder vault and session state | M5, M7, part of M6 | TypeScript | Redis                       | Open connections and network | Yes                                      |
| **S2 Policy & Inspection Engine** | Pure decision function: given a call, session state and a rule version, returns a verdict and any PII found. Stateless                                           | M6                 | Python     | None                        | CPU                          | Yes                                      |
| **S3 Approval Service**           | Lifecycle of every held call: create, notify Slack, receive the click, time out, remind                                                                          | M8                 | TypeScript | Postgres                    | Approvals in flight (low)    | Yes                                      |
| **S4 Control Plane**              | API behind the dashboard: workspaces, users, agent keys, upstreams, tool registry, rules. Compiles and publishes rule versions                                   | M1–M4, M12         | TypeScript | Postgres                    | Admin traffic (low)          | Yes                                      |
| **S5 Audit Ledger**               | Reads every event in order, builds the hash chain, writes checkpoints, answers integrity checks                                                                  | M9                 | TypeScript | Postgres + object storage   | Event volume                 | Yes                                      |
| **S6 Insights**                   | Usage, cost, alerts and policy replay from the event stream                                                                                                      | M10, M11           | Python     | ClickHouse + small Postgres | Event volume, replay jobs    | Live feed, cost and alerts; replay in P2 |

The React dashboard is a single-page app over S4's API, served as static files; it is not a separate service. The stdio wrapper runs on the customer's machine and calls S1.

### Languages and storage

Two languages, each picked for the work its services do (changed on 1 Dec 2026 from three: S4 and S5 moved from .NET to TypeScript). All contracts live in one set of Protobuf files, and `buf` generates typed clients for every language, so the services cannot drift apart.

| Language                | Services                                 | Why                                                                                                                                                                                                                                     | Main libraries                                                                                                                         |
|-------------------------|------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------|
| TypeScript (Node.js 22) | S1, S3, S4, S5, dashboard, stdio wrapper | Network-, streaming- and I/O-heavy services; the most mature MCP SDK and Slack's official Bolt SDK; one language for every service that touches credentials, keys and the hash chain, so `crypto`, `auth` and `errors` are written once | Fastify, NestJS, MCP TypeScript SDK, Slack Bolt, Prisma ORM, ioredis, @grpc/grpc-js, confluent-kafka-javascript, pg-boss, React (Vite) |
| Python 3.12             | S2, S6                                   | Best SQL parsing (sqlglot, many SQL dialects), PII and NLP tooling, ONNX Runtime for later models, analytics and ClickHouse work                                                                                                        | grpcio (asyncio), sqlglot, cel-python, onnxruntime, FastAPI, confluent-kafka, clickhouse-connect, SQLAlchemy 2, Procrastinate          |

**Framework per service (decided 1 Dec 2026)**

| Service             | Framework                                                                 | Why this one                                                                                                                                                               | Data and jobs                                                                                                                                                                           |
|---------------------|---------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| S1 Edge Gateway     | Fastify                                                                   | Lowest overhead per request on the hot path; first-class streaming for SSE and chunked replies                                                                             | ioredis (Lua scripts), @grpc/grpc-js client, Kafka producer with disk spool                                                                                                             |
| S2 Policy Engine    | grpc.aio server, several worker processes                                 | Pure gRPC service, no HTTP needed; worker processes use every CPU core for the 50 ms budget                                                                                | None (stateless)                                                                                                                                                                        |
| S3 Approval Service | Fastify + Slack Bolt (custom receiver)                                    | Small service: one gRPC server, two Slack webhooks, timers                                                                                                                 | Prisma ORM, pg-boss jobs                                                                                                                                                                |
| S4 Control Plane    | NestJS on the Fastify adapter                                             | The largest domain (93 public endpoints, roles, workspace context): modules, dependency injection, guards for roles, validation pipes and OpenAPI generation from the code | Prisma ORM (RLS workspace id set with set_config inside each transaction), pg-boss jobs; own auth module: Argon2id passwords, JWT access tokens (jose), Google through openid-client    |
| S5 Audit Ledger     | Two processes: a ledger writer (Kafka consumer) and a Fastify read API    | The writer is a strict ordered loop, not a web app; the read API is small                                                                                                  | Prisma for queries, plain SQL (postgres.js) on the hot insert path and for partitioned tables, pg-boss for checkpoint, verification, export and partition jobs, AWS KMS SDK for signing |
| S6 Insights         | FastAPI for the internal APIs; an ingester process; Procrastinate workers | Async Python with Pydantic models; jobs kept in S6's own Postgres                                                                                                          | clickhouse-connect, SQLAlchemy 2 + Alembic                                                                                                                                              |
| Dashboard           | React (Vite), React Router, TanStack Query                                | The 30 MVP pages sit behind sign-in, so server rendering adds nothing; a static SPA on S3 + CloudFront needs no servers                                                    | Calls S4 only                                                                                                                                                                           |

### Architecture inside each service

Every service follows Clean Architecture (Robert C. Martin). Code sits in four layers and dependencies point inward only:

| Layer          | Holds                                                                                         | May import              |
|----------------|-----------------------------------------------------------------------------------------------|-------------------------|
| domain         | Entities, value objects, domain rules and errors                                              | domain, packages/errors |
| application    | One use case per file, ports (interfaces) for storage, cache, events, clock, signer, notifier | domain, contract types  |
| interface      | HTTP routes, gRPC handlers, Kafka consumers, Slack handlers, job handlers                     | application             |
| infrastructure | Port implementations: Prisma/SQL, Redis, Kafka, KMS, Slack, ClickHouse, upstream clients      | application, domain     |

A composition root (main.ts / main.py, or the module file in S4) is the only place that knows concrete classes. S4 has one NestJS module per area (identity, workspaces, agents, upstreams, policies, API keys, budgets, config publish), each with the four layers; modules call each other only through exported use cases. S1 and S2 wire adapters by hand, with no per-request container lookups, to keep the hot path fast. The dependency rule is checked in CI by dependency-cruiser (TypeScript) and import-linter (Python), so a wrong-way import fails the build.

Every background job keeps its state in its own service's Postgres (pg-boss in Node, Procrastinate in Python), so jobs survive restarts and each scheduled job runs once across replicas.

**Main risk:** S2 is Python on the live path with a 50 ms budget. Mitigations: several worker processes behind gRPC, precompiled patterns, a cap on text scanned per call, and latency tests from week 3. Fallback: move SQL and pattern checks into S1 if measured numbers miss.

| Store                              | Used by                         | Holds                                                                          | Why this store                                                          |
|------------------------------------|---------------------------------|--------------------------------------------------------------------------------|-------------------------------------------------------------------------|
| Redis                              | S1 (S3 and S4 write small keys) | Live state and published config                                                | Sub-millisecond reads and atomic counters                               |
| PostgreSQL                         | S3, S4, S5, S6 (small)          | Accounts, rules, approvals, the audit ledger, alert rules                      | Transactions, constraints, strict ordering                              |
| ClickHouse                         | S6                              | 30 days of raw decision and usage events, rollups, replay input                | Fast time-range aggregation over millions of rows; fed by S6's ingester |
| Object storage (S3; MinIO locally) | S5, S6                          | Signed daily audit checkpoints with object lock, audit exports, replay results | Write-once files that nobody, including us, can delete                  |
| Kafka                              | All                             | 30-day event log between services                                              | Many independent readers, and replay                                    |

**Left out on purpose:** MongoDB (no document-shaped data), Elasticsearch (ClickHouse and Loki cover search), a vector database (no v1 feature needs one). immudb was considered for S5 and rejected: building the hash chain ourselves keeps the tamper-evidence explainable.

**How S6 uses ClickHouse**

1.  A small Python ingester in S6 reads `vf.decisions.v1` and `vf.usage.v1` and inserts them into ClickHouse in batches, exactly once per batch (changed from the Kafka table engine; see the Database Design doc).

2.  Raw events land in tables partitioned by day and kept 30 days, matching the replay window.

3.  Materialized views keep hourly and daily rollups for charts and cost reports.

4.  Replay reads a time range, sends each recorded call to S2 with the draft rule, and stores the differences in object storage.

5.  Alert rules run as scheduled queries and publish to `vf.alerts.v1`.

## 5. Service boundaries

Each service owns its data and its decisions; the "must never" column is what keeps the boundaries honest.

| Service                       | Owns                                                                                                         | Must never                                                                                                                    |
|-------------------------------|--------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| S1 Edge Gateway               | Live session state, PII vault, budget counters, loop history, the moment a real credential is used           | Read or write Postgres; make a policy decision itself; wait on Kafka or S3 before answering an agent beyond the approval hold |
| S2 Policy & Inspection Engine | Verdict logic, SQL parsing, PII and secret detection                                                         | Hold credentials, open a database connection, store state between calls, call outside the cluster                             |
| S3 Approval Service           | Approval records and their states, the Slack integration                                                     | Call MCP servers or forward calls itself; change rules                                                                        |
| S4 Control Plane              | Workspaces, users, roles, agent keys, upstreams and encrypted credentials, tool registry, rules and versions | Sit on the live path; read another service's database directly                                                                |
| S5 Audit Ledger               | The ordered event log, hash chain and checkpoints                                                            | Update or delete an audit row; accept writes from anything other than Kafka                                                   |
| S6 Insights                   | Usage rollups, alert rules and alert history, replay jobs and results                                        | Block or change live traffic; write to topics other services rely on, except alerts                                           |

**Two boundary calls worth explaining**

- **Who holds the PII vault?** S1, not S2. S2 only reports *where* PII is in the text; S1 swaps it for placeholders and stores the mapping. This keeps S2 free of any customer data between calls.

- **Who reads credentials?** S4 encrypts and stores them. S1 receives a credential only when publishing config to Redis, encrypted with a key that only S1 can unwrap, and decrypts it in memory at forward time.

## 6. Communication

The rule: a call is synchronous only when the caller cannot continue without the answer. Everything else is an event or a published value.

<figure data-embed="node/41c78273-eeca">

<figcaption>Service communication · sync and async links</figcaption>
</figure>

| \#  | From → To              | How                                                                        | Sync or async | Why                                                                         |
|-----|------------------------|----------------------------------------------------------------------------|---------------|-----------------------------------------------------------------------------|
| 1   | Agent → S1             | HTTPS: MCP over HTTP with streaming; OpenAI-compatible REST with streaming | Sync          | The agent needs the tool or model result                                    |
| 2   | Wrapper → S1           | HTTPS `POST /v1/wrap/check` per message                                    | Sync          | Local servers are checked before each message passes                        |
| 3   | S1 → S2                | gRPC `Evaluate` and `Scan`, 50 ms timeout                                  | Sync          | A verdict is needed before forwarding                                       |
| 4   | S1 ↔ Redis             | Redis commands and Lua scripts                                             | Sync          | Session, budget and vault checks in under a millisecond                     |
| 5   | S1 → MCP servers, LLMs | HTTPS (or stdio through the wrapper)                                       | Sync          | Forward the allowed call                                                    |
| 6   | S1 → S3                | gRPC `CreateApproval`                                                      | Sync          | S1 needs the approval ID before it holds the call                           |
| 7   | S3 → S1                | Redis pub/sub `apr:done`, plus key `apr:{id}`                              | Async         | Wakes the held call; the key covers a missed message                        |
| 8   | S3 ↔ Slack             | Slack Web API out, signed webhook in                                       | Sync          | Post cards, receive clicks                                                  |
| 9   | S4 → Redis             | Write `cfg:*`, publish `cfg:changed`                                       | Async         | Gateways pick up new rules without a restart                                |
| 10  | S2 → S4                | REST `GET /internal/policies/{version}`, cached                            | Sync, rare    | S2 fetches each compiled rule version once                                  |
| 11  | S1, S3, S4 → Kafka     | Produce events                                                             | Async         | Records must never slow the live path                                       |
| 12  | Kafka → S5, S6         | Consumer groups                                                            | Async         | Each reader works at its own pace and can replay                            |
| 13  | S4 → S5, S6            | Internal REST read APIs                                                    | Sync          | The dashboard shows audit, usage and alerts without reading their databases |
| 14  | S6 → S2                | gRPC `Evaluate` with a draft rule version                                  | Sync, batched | Policy replay reuses the real engine                                        |
| 15  | Dashboard → S4         | REST (JSON)                                                                | Sync          | Admin actions                                                               |

The live path has only three synchronous hops (S1 to Redis, S2 and the upstream), plus S3 when approval is needed.

## 7. Kafka topics

Every topic is keyed by workspace, so one workspace's events stay in order while different workspaces spread across partitions. Payloads are versioned Protobuf schemas from the shared `events` package.

| Topic                  | Producer     | Consumers     | What one event is                                                                       | Retention               |
|------------------------|--------------|---------------|-----------------------------------------------------------------------------------------|-------------------------|
| `vf.decisions.v1`      | S1           | S5, S6        | One verdict on one call: agent, tool, tokenized arguments, rule fired, outcome, latency | 30 days (replay window) |
| `vf.usage.v1`          | S1           | S6            | Tokens and cost of one LLM call                                                         | 7 days                  |
| `vf.approvals.v1`      | S3           | S5, S6        | One approval state change: created, approved, rejected, expired                         | 30 days                 |
| `vf.tool-changes.v1`   | S1, S4       | S5, S6        | A tool's description fingerprint changed, or a tool was approved                        | 30 days                 |
| `vf.config-changes.v1` | S4           | S5            | An admin action: rule published, key revoked, upstream added                            | 30 days                 |
| `vf.alerts.v1`         | S6           | S4            | An alert raised, for in-app notifications                                               | 7 days                  |
| `vf.*.dlq`             | Any consumer | Manual review | An event that failed processing 5 times                                                 | 14 days                 |

Kafka keeps 30 days; the permanent record is the ledger in S5's database. Locally, Redpanda runs as a single container and speaks the same protocol.

## 8. Data ownership

Each service owns its own store (a separate database and login per service), and no service reads another's tables; data crosses only through APIs or events.

**Databases and buckets**

| Service             | Store                                                             | Main tables                                                                                                                                          | Notes                                                                                     |
|---------------------|-------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| S4 Control Plane    | Postgres `vf_control`                                             | workspaces, users, memberships, agents, agent_keys (hashed), upstreams, credentials (encrypted), tools, tool_fingerprints, policies, policy_versions | Source of truth for configuration; Prisma Migrate migrations                              |
| S3 Approval Service | Postgres `vf_approvals`                                           | approvals, approval_events, approver_rules, slack_installs                                                                                           | One row per held call                                                                     |
| S5 Audit Ledger     | Postgres `vf_audit` + bucket `vf-audit-checkpoints` (object lock) | audit_events, checkpoints, consumer_offsets                                                                                                          | Database login can INSERT and SELECT only; checkpoint files cannot be deleted             |
| S6 Insights         | ClickHouse `vf_insights`                                          | decisions_raw, usage_raw, usage_hourly, usage_daily, blocked_hourly                                                                                  | Raw events kept 30 days; rollups kept 13 months                                           |
| S6 Insights         | Postgres `vf_insights_meta` + bucket `vf-replay`                  | alert_rules, alerts, replay_jobs                                                                                                                     | Small, frequently updated records that ClickHouse handles poorly; replay results as files |
| S1, S2              | none                                                              | —                                                                                                                                                    | Live path never touches a database                                                        |

**Redis** (one cluster; each service gets its own Redis login limited to its key patterns)

| Key pattern                     | Owner (writes) | Readers | Holds                                                                  | Lifetime                    |
|---------------------------------|----------------|---------|------------------------------------------------------------------------|-----------------------------|
| `cfg:{ws}:*`                    | S4             | S1      | Compiled rule version, agent key lookups, upstream config, tool labels | Until replaced              |
| `sess:{ws}:{session}`           | S1             | S1      | Read flags (untrusted, private), last calls for loop checks            | 24 hours                    |
| `vault:{ws}:{session}`          | S1             | S1      | Encrypted PII placeholder map                                          | 15 minutes, extended on use |
| `budget:{ws}:{scope}:{day}`     | S1             | S1, S6  | Spent and reserved amounts                                             | 2 days                      |
| `apr:{id}` + channel `apr:done` | S3             | S1      | Approval result and the wake-up signal                                 | 1 hour                      |
| `rl:*`                          | S1             | S1      | Rate-limit counters                                                    | Seconds                     |

The `cfg` keys are a published contract: S4 writes them, S1 only reads, and each write carries a version number so S1 can tell exactly which rules it is running.

## 9. Common functionality

Shared concerns are built once in shared packages and used by every service the same way.

**Authentication: three kinds of caller**

| Caller                      | How they prove who they are                                                                                                                                                                          | Checked by    |
|-----------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------|
| A person in the dashboard   | Email + password or Google sign-in through S4's own auth module (Argon2id password hashes, JWT access tokens, Google through OpenID Connect); short-lived access token (15 min) and a refresh cookie | S4            |
| An agent                    | Agent key (`vf_live_…`) in the Authorization header; stored only as a hash; looked up in Redis                                                                                                       | S1            |
| One service calling another | mTLS certificate per service, plus a short signed token carrying the workspace and request IDs                                                                                                       | Every service |
| Slack                       | Slack's request signature and timestamp, plus a one-time nonce to stop replays                                                                                                                       | S3            |

**Authorization**

- Every record and every request carries a workspace ID; every query filters by it. A test suite tries cross-workspace access on every API.

- Roles for people: owner (billing, delete workspace), admin (rules, keys, upstreams), approver (approve and reject only), viewer (read only).

- Approver rules decide who may approve what, for example finance approves refunds and engineering approves SQL.

- Scope lives on the agent, not the key: its grants (upstreams, tools, models) and its budgets and limits. A key only proves which agent is calling; an agent has at most two active keys so it can rotate without downtime.

**Logging, tracing and metrics**

- Structured JSON logs (pino in TypeScript, structlog in Python) with the same fields everywhere: time, level, service, trace ID, workspace, agent, request ID.

- Raw PII and secrets are never logged; logs hold the placeholder form only, and a test checks this.

- One OpenTelemetry trace follows a call from the agent through S1, S2, S3 and Kafka to the audit row.

- Metrics per service (latency, verdict counts, errors) in Prometheus, viewed in Grafana.

**Error handling**

- One error shape everywhere: `{ code, message, rule_id?, request_id, retryable }`, with codes from a shared catalog (for example `VF_POLICY_BLOCKED`, `VF_BUDGET_EXCEEDED`, `VF_APPROVAL_PENDING`).

- Toward agents, errors are translated into the protocol they speak: a JSON-RPC error for MCP, an OpenAI-style error for LLM calls, so agents need no special code.

- Every internal call has a timeout and limited retries with backoff; retries carry an idempotency key so repeats are harmless.

- Kafka consumers are idempotent (each event has a unique ID and sequence number) and send failed events to the dead-letter topic after 5 attempts.

**When something fails**

| Part down           | Effect on agent traffic                                                    |
|---------------------|----------------------------------------------------------------------------|
| S2 Policy Engine    | Write tools blocked, read-only tools allowed (setting per workspace)       |
| S3 Approval Service | Calls needing approval are blocked with a clear error                      |
| Kafka               | No effect; S1 writes events to a local buffer on disk and sends them later |
| Postgres or S4      | No effect; S1 keeps running on the config already in Redis                 |
| Redis               | S1 fails closed: no key, budget or session checks means no forwarding      |

## 10. Shared code and open decisions

The monorepo has one folder per service under `apps/` and the shared pieces under `packages/`.

| Package   | Contents                                                                                                                  | Languages               |
|-----------|---------------------------------------------------------------------------------------------------------------------------|-------------------------|
| `proto`   | gRPC contracts (S1↔S2, S1↔S3, S6→S2); clients generated by `buf`                                                          | TypeScript, Python      |
| `events`  | Kafka event schemas (Protobuf), versioned                                                                                 | TypeScript, Python      |
| `errors`  | Error code catalog as one YAML file; constants generated per language                                                     | TypeScript, Python      |
| `auth`    | Token checks, service identity, workspace context: one small library per language                                         | TypeScript, Python      |
| `logger`  | The same log fields and trace setup in each language, PII-safe                                                            | TypeScript, Python      |
| `config`  | Typed settings checked at startup                                                                                         | TypeScript, Python      |
| `crypto`  | Envelope encryption, key hashing, hash-chain helpers, with shared test vectors so every language computes the same result | TypeScript (S1, S4, S5) |
| `testkit` | Fake MCP servers, attack scenarios, test agents                                                                           | TypeScript, Python      |

Anything shared across languages is defined once (Protobuf or YAML) and generated, never copied by hand.

## 11. Model calls: with and without the LLM proxy

Money budgets and PII restored in model replies only work when the agent's model calls go through S1's `/v1/chat/completions`. The customer brings their own provider key (an `llm_provider` upstream) and keeps paying the provider; Vetoflux never resells models. Without the proxy, Vetoflux still guards every tool call but cannot see or cap token spend.

| Capability                                                         | MCP only (no model key)          | MCP + LLM proxy                                                       |
|--------------------------------------------------------------------|----------------------------------|-----------------------------------------------------------------------|
| Tool policies, approvals, blocking, injection defense              | Yes                              | Yes                                                                   |
| PII masked in tool results; restored into tools on the unmask list | Yes                              | Yes                                                                   |
| PII masked in what the user types into the prompt                  | No                               | Yes                                                                   |
| Daily limit                                                        | Call count (`max_calls_per_day`) | Money (`daily_budget_micros`, `session_budget_micros`) and call count |
| Spend in Insights                                                  | None                             | Per agent, session, model and day                                     |
| Streamed reply with placeholders restored                          | No, the agent sees `[EMAIL_1]`   | Yes (workspace setting, on by default)                                |

**One model call through the proxy, step by step**

1.  **S1** checks the agent key, the LLM grant (`allowed_models`) and the daily call count.

2.  **S1** caps `max_tokens` at the grant's `max_output_tokens` (4096 when unset) and reserves the worst-case cost in Redis against the agent and session budgets. No room left: `429 VF_BUDGET_EXCEEDED` and the provider is never called.

3.  **S2** `Evaluate` (call kind `LLM_CALL`) runs the policy, and `Scan` (direction `LLM_PROMPT`) finds PII in the messages. S1 swaps each value for its session placeholder.

4.  **S1** forwards to the provider with the customer's key, translating the OpenAI format to Anthropic or Gemini when needed.

5.  **S1** streams the reply back, restoring placeholders through a hold-back buffer (S1 Redis tab in the Database Design doc). `Scan` (direction `LLM_RESPONSE`) checks the reply for secrets and injection signals.

6.  When the stream ends, or the client disconnects, **S1** settles the real cost from the provider's usage and publishes `UsageRecorded` on `vf.usage.v1`.

7.  **S6** writes it to `usage_raw` for Insights and alerts; **S5** records it in the audit log.

**Decided for v1 (19 Nov 2026)**

- Model calls join a session with the same `x-vetoflux-session` header as tool calls, so a placeholder from a tool result can be restored in the reply.

- One endpoint, OpenAI-compatible. S1 translates to Anthropic and Gemini; no native `/v1/messages` in v1.

- Agents without the proxy get a daily call limit, not an estimated spend.

- No `/v1/pii/restore` endpoint in v1: putting real values back outside a guarded call is too easy a way to leak them.

**Onboarding decisions (19 Nov 2026)**

- Onboarding is Create workspace and an optional Invite your team. Members and the policy belong to the workspace; everything agent-related happens in Get started (P05): add upstream, review tool labels, create agent and key, connect your code.

- A tool's first definition is approved on first sync unless `ScanToolDefinition` returns findings or label confidence is low; those tools start `held` with a reason shown to the user. Held tools return `VF_TOOL_HELD` until confirmed.

- `can_receive_pii` is never suggested as true; an admin turns it on per tool.

- Rules are not part of setup. When Get started finishes, the user is pointed to rule templates (payments, pii, sql, injection, budget, general). Until a policy is published, every call is allowed and logged. A team that wants to try rules first can publish them as `log_only` and check Replay before switching to the real actions.

**Open decisions**

**Decided on 12 Nov 2026:** S1 and S3 in TypeScript, S2 and S6 in Python, S4 and S5 in .NET. Changed on 1 Dec 2026: S4 and S5 move to TypeScript, so the system uses two languages. ClickHouse for S6 events. S5 stays on Postgres with our own hash chain (immudb rejected). Daily audit checkpoints go to object storage with object lock.

- Dashboard sign-in: decided on 19 Nov 2026 — email and password plus Google sign-in from day one (the API and database already support both); SSO/SAML comes later.

- S1→S3 approval creation: decided in the HLD (ADR-006), gRPC CreateApproval; the wake-up stays Redis pub/sub.

- Deployment for v1: decided in the HLD (ADR-008), Docker Compose for local development and single-VM pilots, Helm on Amazon EKS for staging and production.
