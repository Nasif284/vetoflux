# Vetoflux · Build and launch timeline

Nov 25, 2026 · @Muhammad Nasif

Four weeks of coding in the planned build order, then one week to host on AWS, live by Dec 30, 2026.

## At a glance

<img src="media/image1.png" style="width:6in;height:2.26786in" alt="Build and launch timeline · 5 weeks, 5 milestones" />

Build and launch timeline · 5 weeks, 5 milestones

The weeks follow the module plan's build order: setup, then the live path, then approvals and spend, then records. Week 1 starts Thu 26 Nov.

## Week 1 · Thu 26 Nov – Wed 2 Dec · Foundations and setup

Goal: a signed-in user can create a workspace, add an upstream, see its tools and get an agent key, and the config lands in Redis.

- [ ] Day 1: monorepo (apps/, packages/), Protobuf contracts with buf, Docker Compose with Postgres, Redis, Kafka, ClickHouse; CI on pull requests

- [ ] Days 1–2: S4 (TypeScript, NestJS) sign-in: email and password, Google, email verification link, refresh-token rotation, roles

- [ ] Day 3: workspaces, members and invites; email outbox worker

- [ ] Day 4: agents, keys (HMAC hash, shown once), grants; upstreams with envelope-encrypted credentials (a local key stands in for KMS)

- [ ] Day 5: tool sync and fingerprints, held tools; config bundle publish to Redis (cfg:v1:\*)

- [ ] Days 6–7: dashboard shell (React + Vite): sign-in, sign-up, Get started, Upstreams, Agents

**Done when:** the Get started flow works end to end against S4 on Compose.

## Week 2 · Thu 3 Dec – Wed 9 Dec · The live path

Goal: an agent calls a remote MCP server through Vetoflux, and two of the three demo attacks are stopped.

- [ ] Days 1–2: S1 (TypeScript) MCP proxy over Streamable HTTP and SSE: key lookup, grants, config loaded from the bundle and kept fresh, real credential added on forward

- [ ] Days 2–3: S2 (Python) gRPC Evaluate and Scan: CEL rules, SQL analysis, session taint tracking, PII and secret detection; ValidatePolicy and ScanToolDefinition for S4

- [ ] Day 4: S4 policy drafts, templates, validate and publish; workspace fail modes in S1

- [ ] Day 5: loop breakers and rate limits; decision events to Kafka with the disk spool

- [ ] Days 6–7: dashboard Tools and Policy editor pages; latency check of the S1 → S2 path

**Done when:** a DELETE with no WHERE is blocked, and a send_email after reading an untrusted ticket is blocked.

## Week 3 · Thu 10 Dec – Wed 16 Dec · Approvals, model calls and spend

Goal: the refund demo works on a phone, and model calls go through Vetoflux with budgets and PII protection.

- [ ] Days 1–2: S3 (TypeScript) CreateApproval, Slack app install, approval cards, votes; hold and resume through Redis; approve-later retry within 15 minutes

- [ ] Days 3–4: LLM proxy /v1/chat/completions with streaming; translation to Anthropic and Gemini; budget reserve and settle

- [ ] Day 5: PII placeholders and restore in streamed replies; stdio wrapper (@vetoflux/wrap, /v1/wrap/check)

- [ ] Days 6–7: dashboard Approvals pages and the agent budget settings; latency tests from the HLD

**Done when:** a ₹12,000 stripe_refund is held, approved in Slack and completes, and an agent over budget is stopped.

## Week 4 · Thu 17 Dec – Wed 23 Dec · Records and finish

Goal: every decision is recorded and provable, every v1 screen works, and the code is frozen for hosting.

- [ ] Days 1–2: S5 (TypeScript) ledger: Kafka consumer, hash chain, dedupe, held events, daily signed checkpoints, verification, audit export

- [ ] Days 2–3: S6 (Python) ingester into ClickHouse, live feed, insights and cost APIs, alert rules and the alert job

- [ ] Days 4–5: dashboard Activity, Call detail, Insights, Alerts, Audit, Integrity and exports, Settings

- [ ] Day 6: end-to-end suite: the three attacks, cross-workspace access tests, the PII-in-logs test

- [ ] Day 7: bug fixes only; code freeze in the evening

**Done when:** the full demo runs on Compose and ends on "Verify integrity" with the chain intact.

## Week 5 · Thu 24 Dec – Wed 30 Dec · Hosting

Goal: Vetoflux runs on AWS in Mumbai, deployed from Git, with monitoring and backups switched on.

- [ ] Day 1: Terraform for network, EKS and data (Aurora, ElastiCache, MSK, S3 with Object Lock, KMS keys); ClickHouse Cloud over PrivateLink
  - Each service database must match `docker/postgres/init/`: `REVOKE ALL ON DATABASE … FROM
    PUBLIC` (this takes away TEMP; control-plane refuses to start when its login can create
    temporary objects), `citext` created by the admin role, and the `s4_migrator` / `s4_app`
    logins with CONNECT only (s4-foundation F11, s4-sign-in §4).

- [ ] Day 2: edge: Route 53, certificates, CloudFront and WAF for app. and api., ALB and WAF for gateway.

- [ ] Day 3: GitHub Actions to ECR, Argo CD with Helm; database migrations as a pre-sync job

- [ ] Day 4: OpenTelemetry Collector, Prometheus, Loki, Tempo, Grafana; the SLO alerts, pager and Slack routes

- [ ] Day 5: Slack app and Google sign-in pointed at the live URLs; email through SES; demo data loaded

- [ ] Day 6: smoke tests and the attack suite against the live gateway; check a backup restores

- [ ] Day 7: AWS budget alarms, a short runbook, launch

**Done when:** the three-attack demo runs against gateway.vetoflux.dev.

## Risks and the cut line

The v1 scope is large for four weeks alongside a job and the MCA, so each week ends with a check: if its "done when" isn't met by Wednesday, cut from the list below before the next week starts, rather than pushing everything later.

**Never cut:** the three demo attacks, the Slack approval, and the hash-chained audit log with "Verify integrity".

**Cut first, in this order** (most were moved into v1 on 24 Nov and can go back to Later):

1.  Audit export (keep the integrity check)

2.  Stdio wrapper

3.  Anthropic and Gemini translation (keep OpenAI-compatible calls)

4.  Custom alert rules (keep the built-in ones)

5.  Insights tabs other than Traffic and Costs

6.  Signed daily checkpoints (keep the hash chain)

| Risk                                             | Plan                                                                                                                                                           |
|--------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Two languages and six services slow a solo build | Write contracts first (week 1) so each service builds against generated clients; keep each service to the endpoints the demo and v1 screens need               |
| The Python policy engine misses its 50 ms budget | Measure in week 2; the HLD fallback moves checks into the gateway                                                                                              |
| AWS cost before any revenue                      | Host a lean setup first: one NAT, smallest instances, Aurora Serverless v2, as the HLD's staging account; size up for pilots; budget alarms on day 1 of week 5 |
| Week 5 includes 25 Dec                           | Days 6–7 of week 4 and the launch day are buffers; slip launch to 31 Dec before cutting the smoke tests                                                        |
