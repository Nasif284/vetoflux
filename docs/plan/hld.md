# Vetoflux · System Design & High-Level Design (HLD)

Nov 20, 2026 · @Muhammad Nasif

## 1. Overview

Vetoflux runs on AWS in Mumbai (ap-south-1), as a multi-tenant SaaS from day one, with the gateway also installable in a customer's own cloud. This HLD turns the four plan docs into a runnable system: what is deployed, where, how the parts talk, and what happens when one fails.

**Builds on (source of truth for details):** [Module & Microservices Plan](https://claude.ai/artifact/PVjnno5S3r25usmJmmCgA1) · [API Documentation](https://claude.ai/artifact/DBk4VakdqdpgZMTiTbNz46) · [Database Design](https://claude.ai/artifact/U39yaMQdsQ6brAeRY5AG6p) · [UI/UX Plan](https://claude.ai/artifact/HXTjetDh2N5Y5KU1Q6H4rm). This doc does not repeat tables, endpoints or screens; it places them.

### Two ways to run the gateway

| Mode | Who runs the gateway (S1 + S2) | Who runs everything else | Data that leaves the customer | Phase |
| --- | --- | --- | --- | --- |
| **SaaS** | Vetoflux, in our AWS account | Vetoflux | Calls pass through our gateway; we store tokenized events only | MVP (P0) |
| **Customer-hosted gateway** | The customer, in their own AWS account or Kubernetes cluster | Vetoflux (control plane, approvals, audit, insights) | Tokenized decision and usage events, approval requests; never raw tool payloads, PII or upstream credentials | P2 (the "self-hosted gateway package"), designed for now |

The customer-hosted mode is for regulated buyers (banks, fintechs, health) who must keep tool traffic and personal data inside their network. The design keeps one codebase and one Helm chart for both modes; only configuration differs.

### Goals and targets

| Area | Target | Source |
| --- | --- | --- |
| Policy verdict | S2 answers within 50 ms, or S1 applies the fail mode | Module plan (S2 timeout) |
| Gateway overhead | p95 under 30 ms added to a call (excluding upstream and approval hold) | Proposed for v1, to confirm in week 3 latency tests |
| Config propagation | A published rule, revoked key or paused agent takes effect within about 5 s | API Documentation |
| Approval hold | Call held up to 2 minutes, then a pending ticket | Module plan (M8) |
| Availability | Gateway 99.9 % per month; dashboard 99.5 % | Proposed for v1 |
| Scale, v1 | 100 workspaces, 200 calls/s sustained, 1,000 calls/s burst, about 15 M decision events a day | Proposed sizing basis |
| Audit | Every decision recorded, hash-chained, checkpoint signed daily; ledger row never updated or deleted | Module plan (M9) |
| Retention | Kafka 30 days; ClickHouse raw 30 days, rollups 13 months; ledger per workspace retention class (30d, 1y, 3y, 7y) | Module plan, API Documentation |
| Recovery | RPO 5 minutes, RTO 1 hour for the control plane; gateway keeps serving on cached config | Proposed for v1 |

### Assumptions

- One primary region, ap-south-1 (Mumbai), across 3 Availability Zones. Backups copy to ap-south-2 (Hyderabad). Both keep Indian customers' data in India.
- Customers bring their own MCP servers and LLM provider keys; Vetoflux never resells models.
- A small team (one founder at first) operates it, so managed AWS services are preferred over self-run ones wherever they fit.

## 2. Overall system architecture

Vetoflux has three planes: a **live path** (S1, S2) that every agent call crosses in milliseconds, a **control plane** (dashboard, S4) where people configure it, and a **record path** (S3, S5, S6) fed by Kafka. The live path reads only Redis, so the other two can slow or stop without blocking agents.

&#91;embedded content: System architecture · clients, edge, 6 services, data stores, external systems\]

Traffic enters through one edge layer and splits by host: `app.` and `api.` reach the dashboard and S4, `gateway.` reaches S1. S1 calls S2 for every verdict and S3 only when a call needs a person; S1 alone talks to customers' MCP servers and LLM providers, and S3 alone talks to Slack. Arrows into the data band show which column's services use those stores; the exact owner of each store is in section 3.

### Deployment view

&#91;embedded content: Deployment on AWS · one account, 3 subnet tiers, customer-hosted gateway\]

Only the ALB and NAT gateways have public addresses; EKS nodes and data stores sit in private and isolated subnets. A customer-hosted gateway opens one outbound link to the ALB's `connect.` host and never needs an inbound port. Details and sizes are in section 5.

### Full system design

One drawing holds every layer, read left to right: clients, the edge (CloudFront + WAF for `app.` and `api.`, ALB + WAF for `gateway.` and `connect.`), the EKS cluster with the request path, control services, the Kafka topics and the records and analytics stores, then external systems, the customer-cloud gateway, observability, and delivery and recovery. The [editable version is in Eraser](https://app.eraser.io/workspace/X8VZI1KqWZ7VoSq8K2ph?diagram=VPskag_V4xDdUo142f-3) next to the sequence and ER diagrams.

&#91;image: Vetoflux system design: clients, edge, EKS services with Kafka topics and data stores, external systems, customer-cloud gateway, observability, delivery and recovery\]

**Line colours:** blue is REST, green is gRPC, grey dashed is Kafka, purple is Redis, red is a call to an outside system and orange dashed is telemetry. Each Kafka topic box names its consumers. Only `app.` and `api.` pass through CloudFront; `gateway.` and `connect.` go straight to the ALB, with AWS WAF attached there, because CloudFront waits at most about 60 seconds for an origin response and a held approval can take 2 minutes.

## 3. Components and their responsibilities

Each component owns one job and one store; data crosses only through APIs, events or the published Redis config. Service scope, "must never" rules and table lists stay in the Module plan (sections 4, 5 and 8); this table adds where each one runs and who it talks to.

### Entry points

| Component | Responsibility | Talks to | Runs on (AWS) |
| --- | --- | --- | --- |
| **Dashboard (React SPA)** | Web app for M12: onboarding, all screens, search, settings. No business logic; every action is a call to S4 | S4 over REST (`api.vetoflux.dev/api/v1`) | EKS pods behind CloudFront |
| **Edge layer ("API gateway")** | Public entry for both hosts: TLS, WAF rules, DDoS protection, routing by host and path. `app.` serves the dashboard's static files from an S3 bucket, `api.` goes to S4, `gateway.` to S1 | Dashboard, S4, S1 | Route 53, CloudFront (app., api. only), AWS WAF on CloudFront and on the ALB, Shield Standard, Application Load Balancer |
| **stdio wrapper and SDK** | Runs on the customer's machine. Wrapper checks each local MCP message with S1 (`POST /v1/wrap/check`); the SDK adds the session header | S1 | Customer's machine (npm `@vetoflux/wrap`) |

Amazon API Gateway is not used in front of S1: its 29–30 s request limit breaks the 2-minute approval hold and long streamed replies. The ALB allows idle timeouts up to 4,000 s and passes streaming through (ADR-003).

### Services

| Service | Responsibility | Owns | Called by | Calls | Runs on (AWS) |
| --- | --- | --- | --- | --- | --- |
| **S1 Edge Gateway** (TypeScript) | Every agent call: key check, grants, budget reserve, loop breakers, PII placeholders, forward, block or hold | Redis live state, PII vault, local event buffer | Agents, wrapper | Redis, S2 (gRPC), S3 (gRPC), upstreams, Kafka | EKS, own node group, behind ALB |
| **S2 Policy & Inspection** (Python) | Stateless verdict: CEL rules, SQL analysis, PII and secret detection, tool-definition scan | Nothing between calls | S1, S6 (replay), S4 (definition scan) | S4 once per rule version | EKS, CPU-sized pods next to S1 |
| **S3 Approval Service** (TypeScript) | Held-call lifecycle: create, post Slack card, take the click, remind, expire | `vf_approvals` | S1, Slack webhooks | Slack, Redis (`apr:*`), Kafka, SES (later) | EKS |
| **S4 Control Plane** (TypeScript, NestJS) | Dashboard API: identity, workspaces, agents, keys, upstreams, tools, policies; compiles and publishes config | `vf_control`, encrypted credentials | Dashboard, S2, internal callers | Redis (`cfg:*`), Kafka, KMS, S5 and S6 read APIs, SES | EKS |
| **S5 Audit Ledger** (TypeScript) | Reads events in order, builds the hash chain, writes signed daily checkpoints, answers integrity checks and exports | `vf_audit`, `vf-audit-checkpoints` bucket | S4 (read API) | Kafka (consume), S3 Object Lock, KMS (signing) | EKS, one consumer per partition |
| **S6 Insights** (Python) | Live feed, cost, alerts, policy replay | ClickHouse `vf_insights`, `vf_insights_meta`, `vf-replay` bucket | S4 (read API) | Kafka, ClickHouse, S2 (replay), Kafka `vf.alerts.v1` | EKS: ingester, API, replay workers |
| **Gateway connector** (new, part of S1) | Customer-hosted mode only: pulls signed config bundles from S4, forwards events and approval requests to the SaaS over one outbound mTLS link | Local copy of `cfg:*` | S1 | S4, S3, event ingest endpoint | Customer's cluster, alongside S1 |

### Data stores

| Store | Holds | Used by | Service (AWS) |
| --- | --- | --- | --- |
| PostgreSQL | `vf_control`, `vf_approvals`, `vf_audit`, `vf_insights_meta` (separate database and login each) | S3, S4, S5, S6 | Amazon Aurora PostgreSQL, Multi-AZ |
| Redis | Published config, sessions, PII vault, budgets, approvals, rate limits | S1 (S3, S4 write small keys) | Amazon ElastiCache (Valkey/Redis OSS), cluster mode, Multi-AZ, per-service ACL users |
| Kafka | 30-day event log, 6 topics + DLQs | All | Amazon MSK (provisioned, 3 brokers across 3 AZs) |
| ClickHouse | Raw events 30 days, rollups 13 months | S6 | ClickHouse Cloud on AWS, same region, over PrivateLink (ADR-005) |
| Object storage | Signed audit checkpoints (Object Lock), exports, replay results | S5, S6 | Amazon S3 |
| Keys | Credential envelope keys, checkpoint signing key, config bundle signing key | S1, S4, S5 | AWS KMS |

### External integrations

| System | Direction | Used for | Through |
| --- | --- | --- | --- |
| MCP servers (customer's) | Out from S1 | The tools agents call | HTTPS streaming, or stdio via the wrapper |
| LLM providers (OpenAI, Anthropic, Gemini) | Out from S1 | Model calls, customer's own key | HTTPS streaming |
| Slack | Both, S3 | Approval cards and clicks, alerts | Web API out, signed webhook in |
| Google | Both, S4 | Dashboard sign-in | OAuth 2.0 with PKCE |
| Email | Out, S4 and S3 | Verification, password reset, invites; later approvals | Amazon SES |

## 4. Sequence diagrams

Six flows cover every important interaction: one per path an agent call can take, plus config, audit and replay. The diagrams live in the Vetoflux Eraser file next to the ER diagrams, so they can be edited with the rest of the design.

| # | Flow | What it shows | Key rule |
| --- | --- | --- | --- |
| HLD-1 | [MCP tool call with policy check](https://app.eraser.io/workspace/X8VZI1KqWZ7VoSq8K2ph?diagram=Zht1ZWUK6l3aHNQAWW-W) | Key and grant check, loop and rate limits, S2 verdict, forward with the real credential, PII masked in the result, decision event | S2 has 50 ms; past that the workspace fail mode decides |
| HLD-2 | [Approval hold in Slack](https://app.eraser.io/workspace/X8VZI1KqWZ7VoSq8K2ph?diagram=m5YBfnTkGeU9o8RRhw-S) | S1 asks S3 over gRPC, S3 posts the Slack card, the click wakes S1 through Redis | Held up to 2 minutes, then a pending ticket |
| HLD-3 | [Rule publish reaches the gateways](https://app.eraser.io/workspace/X8VZI1KqWZ7VoSq8K2ph?diagram=Hamsw6ulYTz90UsB125d) | S2 validates, S4 stores the version, writes `cfg:*` and signals `cfg:changed`; customer-hosted gateways pull a signed bundle | Takes effect in about 5 s; S1 never reads Postgres |
| HLD-4 | [Audit chain, checkpoint and query](https://app.eraser.io/workspace/X8VZI1KqWZ7VoSq8K2ph?diagram=_UR74M_NssVHdGTqCpw_) | S5 chains each event in order, signs a daily checkpoint with KMS, answers reads and integrity checks through S4 | Ledger rows are insert-only; checkpoints sit under Object Lock |
| HLD-5 | [Policy replay](https://app.eraser.io/workspace/X8VZI1KqWZ7VoSq8K2ph?diagram=Iu1E9n8lUQ-PFJI6bjvV) | S6 replays recorded calls from ClickHouse through S2 with the draft rule and stores the differences | Replay uses the real engine on a separate S2 pool, so it never slows live calls |
| HLD-6 | [Streamed model call through the LLM proxy](https://app.eraser.io/workspace/X8VZI1KqWZ7VoSq8K2ph?diagram=dxfXEB_g2zIzpTbpQKZh) | Call limit, budget reserve, PII placeholders, streamed reply with values restored, cost settled | Worst-case cost is reserved before the provider is called |

All six use the same error shape and codes as the API Documentation, and every flow that decides or changes something emits a Kafka event so S5 can record it.

## 5. Deployment architecture and infrastructure

Production runs on one Amazon EKS cluster across 3 Availability Zones in ap-south-1, with managed AWS data services in isolated subnets. The same Helm charts deploy the SaaS and the customer-hosted gateway.

### AWS accounts

| Account | Holds |
| --- | --- |
| `vetoflux-prod` | Production VPC, EKS, data stores, KMS keys |
| `vetoflux-staging` | A smaller copy of production for release checks |
| `vetoflux-shared` | ECR image registry, Terraform state, CI roles, central logs |

All three sit under AWS Organizations with IAM Identity Center for people and GitHub OIDC roles for CI; nobody uses long-lived access keys.

### Network (per environment)

| Subnet tier | In it | Reachable from |
| --- | --- | --- |
| Public (3 AZs) | ALBs, NAT gateways | Internet, through CloudFront and WAF |
| Private app (3 AZs) | EKS nodes and pods | ALBs; outbound through NAT |
| Isolated data (3 AZs) | Aurora, ElastiCache, MSK | EKS pods only, by security group; no internet route |

- VPC endpoints for S3, KMS, ECR, STS, Secrets Manager and CloudWatch keep AWS traffic off the internet.
- ClickHouse Cloud is reached over AWS PrivateLink.
- S1's outbound calls to customer MCP servers and LLM providers leave through NAT gateways with fixed Elastic IPs, so customers can allowlist Vetoflux by IP.

### EKS layout

| Node group | Runs | Instance type (start) | Scaling |
| --- | --- | --- | --- |
| `gateway` | S1, S2 | c7g.xlarge (Graviton), on-demand | HPA on CPU and open connections; Karpenter adds nodes; min 3 (one per AZ) |
| `core` | S3, S4, S5, S6 API, connector ingest (the dashboard is static files on S3 + CloudFront, not a pod) | m7g.large, on-demand | HPA on CPU; min 2 per service across AZs |
| `workers` | S6 ingester, replay workers, batch jobs | m7g.large, Spot | Scale on Kafka lag and replay queue depth; can drop to 0 |
| observability | OpenTelemetry Collector gateway, Loki, Tempo, Pyroscope (the collector agent runs as a DaemonSet on every node) | m7g.large, on-demand | HPA on ingest rate; min 2 across AZs; storage in S3, so pods stay stateless |

Ingress: AWS Load Balancer Controller creates the ALBs; cert-manager with AWS Private CA issues the per-service mTLS certificates; External Secrets pulls service secrets from Secrets Manager; pods reach AWS through IAM Roles for Service Accounts.

### Customer-hosted gateway

The customer runs only the live path; everything else stays in the Vetoflux SaaS.

| Runs in the customer's cloud | Stays in Vetoflux SaaS |
| --- | --- |
| S1 Edge Gateway, S2 Policy Engine, the gateway connector, Redis (their own ElastiCache or the bundled one) | Dashboard, S4, S3, S5, S6, Kafka, Postgres, ClickHouse |

- **Packaging:** Helm chart `vetoflux-gateway` for EKS or any Kubernetes; a Docker Compose bundle for a single VM pilot. Images are signed and pulled from a public ECR repository.
- **Connection:** one outbound HTTPS link to `connect.vetoflux.dev` on port 443 with mTLS; no inbound ports. The connector pulls KMS-signed config bundles (the same content as `cfg:*`), sends events in batches, and opens approval requests with S3.
- **Credentials:** upstream credentials stay in the customer's AWS Secrets Manager or Kubernetes secrets. S4 stores only a reference, so Vetoflux never holds them (ADR-007).
- **Data:** only tokenized events leave the customer's network: the same `vf.decisions.v1` and `vf.usage.v1` payloads, which carry placeholders, never raw PII.

### Environments

| Environment | Where | Shape |
| --- | --- | --- |
| Local | Developer laptop | Docker Compose: Postgres, Redis, Redpanda, MinIO, ClickHouse, all six services |
| Staging | `vetoflux-staging`, ap-south-1 | Same Terraform and Helm as prod; single NAT, smallest instances, Aurora Serverless v2 at minimum |
| Production | `vetoflux-prod`, ap-south-1, 3 AZs | As described above |

### Delivery pipeline

1. GitHub Actions on every pull request: `buf generate` and contract checks, lint, unit tests, cross-workspace access tests, the PII-in-logs test.
2. On merge: build multi-arch (arm64, amd64) images per changed service, scan with ECR scanning, sign, push to ECR.
3. Argo CD syncs Helm releases to staging automatically; database migrations (Prisma Migrate, Alembic, ClickHouse) run as a pre-sync job. The dashboard build is uploaded to its S3 bucket and the CloudFront cache is invalidated.
4. Latency and attack-scenario suites from `testkit` run against staging.
5. Production syncs after a manual approval; S1 rolls out canary first (10 % of pods) with automatic rollback on error-rate or latency alarms.

All infrastructure is Terraform, one module per layer (network, EKS, data, edge, observability), applied per account.

### Starting size for v1

| Resource | Size | Notes |
| --- | --- | --- |
| EKS | 3 × c7g.xlarge, 3 × m7g.large, Spot workers as needed | About 200 calls/s sustained before scaling out |
| Aurora PostgreSQL | db.r7g.large writer + 1 reader, Multi-AZ | One cluster, four databases, four logins |
| ElastiCache | cache.r7g.large, 1 shard, 1 replica per AZ | Cluster mode on so shards can be added |
| MSK | 3 × kafka.m7g.large, 3 AZs | Replication factor 3, min in-sync replicas 2 |
| ClickHouse Cloud | Smallest production tier | Grows with event volume |
| S3 | Standard, Object Lock in compliance mode for checkpoints | Lifecycle to Glacier for exports past 90 days |

A deployment diagram is in section 2.

## 6. Scalability

The live path scales by adding stateless S1 and S2 pods, because all state sits in Redis; the record path scales by Kafka partitions. Nothing on the live path waits on a database, so admin and analytics load never slows agent calls.

| Part | Grows with | How it scales | First limit to watch |
| --- | --- | --- | --- |
| S1 Edge Gateway | Open connections, calls/s | Stateless pods behind the ALB; HPA on CPU and connection count. Held calls only keep a socket open, so pods are sized for connections, not CPU | Connections per pod during approval holds |
| S2 Policy Engine | CPU per call | Several worker processes per pod behind gRPC; precompiled CEL and patterns; cap on text scanned per call | p95 against the 50 ms timeout; fallback moves SQL and pattern checks into S1 |
| Redis | Keys per workspace, ops/s | Cluster mode; keys hash by workspace so one tenant's keys share a slot range; add shards online | Memory for PII vaults and sessions (15 min and 24 h TTLs keep it bounded) |
| Kafka (MSK) | Events/s | Topics keyed by workspace; start with 12 partitions per high-volume topic; add brokers and partitions | Partition count fixes consumer parallelism for S5 and S6 |
| S5 Audit Ledger | Events/s | One consumer per partition; the chain is per workspace, so workspaces on different partitions build chains in parallel | One very busy workspace on one partition |
| S6 Insights | Events/s, replay jobs | Ingester batches inserts; replay workers scale on queue depth and call S2 in batches | ClickHouse insert rate; replay load on S2 (separate S2 pool for replay) |
| ClickHouse | Rows | Day partitions, 30-day TTL on raw tables, rollups by materialized views | Storage tier; query time on 30-day ranges |
| Aurora PostgreSQL | Admin and approval writes | Low volume; add a reader for dashboard reads; vertical scaling | `vf_audit` row growth, bounded by each workspace's retention class |
| S3, S4 | Admin traffic | 2+ pods each; rarely the bottleneck | None expected in v1 |

**Large tenants.** If one workspace dominates a partition, it can move to a dedicated partition or, in the customer-hosted mode, to its own gateway, without code changes.

**Rate limits.** S1 enforces `max_calls_per_minute` per agent (`rl:*` keys) and a per-workspace ceiling, so one noisy agent cannot starve others. The edge layer adds WAF rate rules per IP for `api.` and `app.`.

**Caching.** S1 keeps a short in-process cache of `cfg:*` (refreshed on `cfg:changed`), so key lookups and rule loads rarely reach Redis. S2 caches each compiled rule version after one fetch from S4.

## 7. Security

Vetoflux sits between agents and a customer's most sensitive tools, so it is built to hold as little as possible: agent keys only as hashes, credentials only encrypted, PII only as placeholders, and no raw payloads in any store.

### Identity and access

| Caller | Proof | Checked by |
| --- | --- | --- |
| Person in the dashboard | Email and password or Google sign-in; 15-minute access token, HTTP-only refresh cookie, optional TOTP | S4 |
| Agent | `vf_live_` key in the `Authorization` header; stored as a hash, looked up in Redis | S1 |
| Service to service | mTLS certificate per service (AWS Private CA) plus a short signed token with workspace and request IDs | Every service |
| Slack | Request signature, timestamp and a one-time nonce | S3 |
| Customer-hosted gateway | mTLS client certificate issued per gateway at registration, revocable from the dashboard | Connector ingest in SaaS |
| Engineers and CI | IAM Identity Center with MFA; GitHub OIDC roles; no long-lived keys; break-glass role alarmed | AWS |

Roles (owner, admin, approver, viewer) and approver rules follow the Module plan, section 9.

### Tenant isolation

- Every row, Redis key, Kafka message and ClickHouse row carries the workspace ID; every query filters by it, and a test suite tries cross-workspace access on every API.
- Each service has its own database login and Redis ACL user limited to its own key patterns.
- Customers who need hard isolation of the live path use the customer-hosted gateway.

### Data protection

| Data | At rest | In transit | Extra control |
| --- | --- | --- | --- |
| Upstream credentials | Envelope encryption: per-workspace data key wrapped by a KMS key; ciphertext in `vf_control` | Published to Redis re-encrypted for S1 only; decrypted in S1 memory at forward time | Customer-hosted mode: never leave the customer's cloud |
| Agent keys | Hash only (algorithm as in the Database Design doc); full key shown once | TLS | At most two active keys per agent |
| PII in calls | Placeholder vault in Redis, encrypted, 15-minute TTL | TLS | Events and logs carry placeholders only; a test checks logs |
| Audit ledger | Aurora encryption (KMS); INSERT and SELECT only login | TLS | Daily checkpoint signed with a KMS asymmetric key, stored in S3 Object Lock (compliance mode) |
| All stores | KMS encryption on Aurora, ElastiCache, MSK, S3, EBS | TLS 1.2+ everywhere, mTLS inside the cluster | Key rotation yearly; KMS key policies per service role |

### Network and edge

- AWS WAF managed rule sets plus rate rules on CloudFront for `app.` and `api.`, and on the ALB for `gateway.` and `connect.`; Shield Standard on both.
- Data stores sit in isolated subnets with no internet route; security groups allow only the owning service.
- Kubernetes network policies stop pods from talking to anything outside their declared peers (for example, S2 has no egress beyond S4 and DNS).
- S1's egress to upstreams uses fixed IPs and blocks private and metadata address ranges, so an upstream URL cannot be pointed at internal AWS addresses (SSRF).

### Supply chain and secrets

- Images built in CI, scanned, signed; the cluster admits only signed images.
- Service secrets in AWS Secrets Manager, synced by External Secrets; nothing secret in Git or Helm values.
- Dependencies pinned and scanned on every pull request.

### Compliance

Data stays in India (ap-south-1, backups in ap-south-2), which fits the DPDP Act 2023 and the expectations of RBI-regulated fintech buyers. AWS CloudTrail, AWS Config and GuardDuty run in every account. SOC 2 Type I is a later step; the audit ledger and access logs are designed to supply its evidence.

## 8. Fault tolerance

The gateway keeps answering agents when anything except Redis is down: it runs on the config already in Redis, buffers events on disk, and applies each workspace's fail mode when the policy engine is unreachable.

### When a part fails

| Part down | Effect on agent traffic | Recovery |
| --- | --- | --- |
| S2 Policy Engine (or over 50 ms) | Workspace fail mode applies: write tools blocked (`fail_mode_write_tools: closed`), read tools allowed (`fail_mode_read_tools: open`) by default | Pods restart; HPA adds capacity; alarm on fail-mode decisions |
| S3 Approval Service | Calls that need approval are blocked with a clear error; other calls unaffected | Held approvals live in `vf_approvals`; S3 resumes reminders and expiry on restart |
| Kafka (MSK) | None; S1 writes events to a local disk buffer and sends them later | Buffer drains in order; consumers are idempotent |
| S4 or Aurora | None; S1 keeps the config in Redis. Dashboard and config changes pause | Aurora Multi-AZ failover in about a minute |
| Redis (ElastiCache) | S1 fails closed: no key, budget or session check means no forwarding | Multi-AZ replica promoted automatically; S1 retries |
| S5 or S6 | None; they catch up from Kafka at their own pace (30 days kept) | Consumer lag alarm |
| ClickHouse | Insights and replay pause; the ledger is unaffected | Ingester resumes from its Kafka offset |
| One Availability Zone | Pods and data replicas in the other two AZs carry on | ALB and EKS spread across 3 AZs |
| The whole region | Outage; customer-hosted gateways keep serving on cached config, with events buffered | Restore in ap-south-2 from backups (below) |
| Link to SaaS (customer-hosted) | Gateway serves on its last signed config bundle; events and approval requests queue locally; calls needing approval follow the S3-down rule | Connector reconnects and drains its queue |

### Patterns used everywhere

- Timeouts on every internal call, limited retries with backoff, and an idempotency key on each retry.
- Kafka consumers dedupe by event ID and sequence; after 5 failures an event goes to its `.dlq` topic.
- Health checks: liveness and readiness probes per pod; S1 reports not-ready until it has loaded config from Redis.
- Pod disruption budgets and spread across AZs, so a node drain never takes the gateway below one pod per AZ.
- Graceful shutdown: S1 stops taking new calls, lets held calls finish or hands them back with a pending ticket, then exits.

### Backup and disaster recovery

| Store | Backup | Restore target |
| --- | --- | --- |
| Aurora | Continuous backup (point in time, 35 days); daily snapshot copied to ap-south-2 | RPO 5 min in region; RTO 1 h |
| S3 checkpoints and exports | Cross-region replication to ap-south-2, Object Lock kept | No loss |
| Kafka | Not backed up; it is a 30-day buffer, not the record | Rebuilt; S5 ledger is the record |
| ClickHouse | ClickHouse Cloud backups | Rollups restorable; raw events can be rebuilt from Kafka within 30 days |
| Redis | Not backed up | Rebuilt by S4 republishing all `cfg:*`; sessions and vaults are short-lived by design |
| Infrastructure | Terraform and Helm in Git | A new region can be built from code; a restore drill runs every quarter |

## 9. Monitoring and observability

Every service emits metrics, logs and traces through OpenTelemetry into one Grafana stack: Prometheus for metrics, Loki for logs, Tempo for traces and Pyroscope for profiles, all viewed and alerted on in Grafana. One trace ID ties an agent's call from S1 through S2, S3 and Kafka to its audit row, and the same ID is in every log line and every error returned to the customer.

This is the **operations** view, for us. Customers see their own data in Insights (S6, from Kafka and ClickHouse). The two never mix: customers never get Grafana access, and Grafana never stores raw payloads or PII.

&#91;embedded content: Telemetry pipeline · OpenTelemetry to Grafana, 5 stores, 3 alert routes\]

Services send OTLP to the collector agent on their node; the collector gateway samples, redacts and routes each signal to its store; Grafana reads all five stores and sends alerts by severity. Customer-hosted gateways send only a heartbeat.

### Stack

| Layer | Choice | Runs on | Notes |
| --- | --- | --- | --- |
| Instrumentation | OpenTelemetry SDKs: Node (S1, S3, S4, S5, dashboard), Python (S2, S6) | In each service | Auto-instrumentation for HTTP, gRPC, Redis, Kafka, Postgres; W3C `traceparent` carried over HTTP, gRPC metadata and Kafka headers |
| Collection | OpenTelemetry Collector: an **agent** DaemonSet on every node, a **gateway** Deployment per environment | EKS | Agent takes OTLP from pods, tails container logs, adds Kubernetes labels. Gateway does tail sampling, redaction, batching and routing |
| Metrics | Amazon Managed Service for Prometheus | AWS managed | Collector gateway remote-writes; PromQL in Grafana |
| Logs | Grafana Loki, simple scalable mode | EKS, chunks in S3 | Labels: service, env, level, namespace only; everything else is a structured field |
| Traces | Grafana Tempo | EKS, blocks in S3 | Metrics generator builds service-graph and span metrics into Prometheus |
| Profiles | Grafana Pyroscope (P2) | EKS, S3 | Continuous CPU and memory profiles for S1 and S2, the latency-critical pair |
| Dashboards and alerts | Amazon Managed Grafana | AWS managed, private VPC data sources | Data sources: Prometheus, Loki, Tempo, Pyroscope, CloudWatch; Grafana Alerting for all rules |
| Paging | Grafana IRM (or PagerDuty) plus Slack `#vf-alerts` | SaaS | Phone page for critical; Slack for warnings |
| AWS resources | CloudWatch metrics for ALB, Aurora, ElastiCache, MSK, NAT, read straight into Grafana | AWS managed | MSK open monitoring also exposes Kafka metrics in Prometheus format |
| Synthetic checks | A synthetic agent (from `testkit`) every minute in each environment | EKS cron job | Makes a real tool call through `gateway.` to a fake MCP server and checks the verdict and the audit row arrive |

### Pipeline rules

- **Sampling at the collector gateway:** keep 100 % of traces with an error, a block, a hold, a fail-mode decision or latency above p99; keep 10 % of ordinary allowed calls. Collector agents route spans by trace ID so each trace is sampled whole.
- **Redaction:** a collector processor drops any attribute or log field that matches card, PAN, Aadhaar or email patterns, as a second line behind the services' own placeholder-only logging. A CI test sends a fake PAN through every service and fails if it reaches Loki or Tempo.
- **Cardinality limits:** `workspace` is allowed as a label only on S1 request metrics; agent, tool, session and request IDs never become metric labels. They live in traces, logs and ClickHouse.
- **Correlation:** latency histograms carry exemplars that open the slow trace in Tempo; each span links to its logs in Loki by `trace_id`; a customer's `request_id` from any error finds the trace and logs in one search.
- **As code:** dashboards (JSON in Git), alert rules, contact points and SLOs are applied by Terraform with the Grafana provider, reviewed like any other change.

### Key metrics per component

| Component | Metrics to emit (names to adopt) | Why it matters |
| --- | --- | --- |
| S1 Edge Gateway | `vf_gateway_requests_total{kind,verdict}`, `vf_gateway_overhead_seconds` (histogram), `vf_gateway_upstream_seconds`, `vf_gateway_held_calls`, `vf_gateway_open_connections`, `vf_gateway_failmode_decisions_total`, `vf_gateway_event_buffer_bytes`, `vf_gateway_config_version` | Overhead SLO, fail-mode use, held connections, stale config, Kafka backlog |
| S2 Policy Engine | `vf_policy_eval_seconds`, `vf_policy_timeouts_total`, `vf_policy_scan_bytes`, worker queue depth | The 50 ms budget and the first sign the fallback is needed |
| S3 Approvals | `vf_approvals_pending`, `vf_approval_decision_seconds`, `vf_approvals_expired_total`, Slack API errors | Approvers who are slow or unreachable |
| S4 Control Plane | HTTP rate, errors and duration per route; `vf_config_publish_seconds` (publish to every S1 loaded) | Dashboard health and the 5-second propagation target |
| S5 Audit Ledger | Consumer lag, `vf_ledger_append_seconds`, `vf_ledger_integrity_ok`, `vf_ledger_checkpoint_age_seconds` | A broken or stalled chain is a compliance incident |
| S6 Insights | Ingest lag, ClickHouse insert errors, `vf_replay_jobs_queued`, replay duration | Live feed freshness and replay load on S2 |
| Kafka, Redis, Aurora | Partition lag and under-replicated partitions; Redis memory, evictions, latency; Aurora CPU, connections, replica lag | The shared dependencies every service needs |
| Customer-hosted gateways | Heartbeat through the connector: version, config version, error rate, buffer depth | Fleet view without pulling their traffic or traces |

Customer-hosted gateways also expose the same `/metrics` and OTLP export, pointed at the customer's own Prometheus or Grafana; only the small heartbeat reaches us.

### Dashboards

| Dashboard | Shows |
| --- | --- |
| Service overview | Traffic, errors, latency and saturation for every service, with the Tempo service graph |
| Live path | S1 overhead split into key check, Redis, S2 and upstream; verdict mix; fail-mode decisions; held calls |
| Approvals | Pending count, time to decision, expiries, Slack delivery errors |
| Record pipeline | Kafka lag per consumer group, DLQ counts, S5 chain append rate and integrity, S6 ingest lag |
| Data stores | Aurora, ElastiCache, MSK and ClickHouse health from CloudWatch and Prometheus |
| Gateway fleet | Every customer-hosted gateway: version, last heartbeat, config version behind or current |
| SLOs | Each SLO's 30-day attainment and remaining error budget |
| Cost | AWS spend by service tag and per-environment trend, from Cost Explorer data |

### Service-level objectives

| SLO | Target | Measured from |
| --- | --- | --- |
| Gateway availability (non-5xx answers from S1) | 99.9 % per 30 days | S1 request metrics |
| Gateway overhead | p95 under 30 ms, p99 under 80 ms | `vf_gateway_overhead_seconds` |
| S2 verdict time | p99 under 50 ms | `vf_policy_eval_seconds` |
| Config propagation | 99 % within 5 s | `vf_config_publish_seconds` |
| Event delivery to the ledger | 99 % within 60 s | Event time to S5 append time |
| Dashboard API availability | 99.5 % per 30 days | S4 HTTP metrics |

Error-budget rule: if a gateway SLO has burned more than half its monthly budget, feature releases to S1 and S2 pause until it recovers.

### Alerts

| Alert | Fires when | Severity |
| --- | --- | --- |
| Gateway budget burn | 5xx or timeouts burn the monthly budget 14× too fast over 5 min and 1 h | Page |
| Fail mode in use | Any workspace decided by fail mode for over 1 min | Page |
| Redis unreachable | S1 cannot reach Redis for 30 s | Page |
| Audit chain broken | `vf_ledger_integrity_ok` is 0, or no checkpoint for 26 h | Page |
| Synthetic call failed | 3 synthetic agent checks in a row fail | Page |
| S1 event buffer growing | Buffer rising for 5 min (Kafka down or slow) | Warning |
| Consumer lag | S5 or S6 behind by over 5 minutes of events | Warning |
| DLQ not empty | Any `.dlq` topic receives an event | Warning |
| Config stale | An S1 pod runs an older config version for over 1 min | Warning |
| Gateway fleet | A customer-hosted gateway misses heartbeats for 10 min | Warning (and email the customer) |
| Certificate expiry | Any mTLS or public certificate within 14 days of expiry | Warning |
| Watchdog | An always-firing alert stops arriving at the pager | Page (the monitoring itself is down) |

Every alert carries a runbook link in its annotations, and the runbooks live in the repo next to the service.

### Retention

| Signal | Kept | Where |
| --- | --- | --- |
| Metrics | 150 days, raw | Managed Prometheus |
| Logs | 30 days searchable, then 1 year archived | Loki on S3, then S3 Glacier |
| Traces | 14 days | Tempo on S3 |
| Profiles | 14 days | Pyroscope on S3 |

## 10. Architecture decision records

Ten decisions shape this design; nine are new here and wait for your review, and ADR-006 confirms what the Module plan's communication table already says. Accepting ADR-008 closes the Module plan's open question on v1 deployment.

| ADR | Decision | Alternatives considered | Why | Status |
| --- | --- | --- | --- | --- |
| 001 | Two hosting modes from one codebase: SaaS first, customer-hosted gateway (live path only: S1, S2, connector, Redis) in P2 | SaaS only; full self-hosted stack | Regulated buyers keep traffic and PII in their network, while we keep one control plane to run and upgrade | Proposed |
| 002 | Amazon EKS for all services, one Helm chart per release | ECS on Fargate; EC2 with Compose | Customer-hosted gateways run on the customer's Kubernetes, so one chart serves both modes; Karpenter and managed node groups keep ops small | Proposed |
| 003 | CloudFront + AWS WAF + ALB as the edge, not Amazon API Gateway | API Gateway REST or HTTP API | API Gateway caps a request at 29–30 s, which breaks the 2-minute approval hold and long streams; ALB allows up to 4,000 s idle and streams. CloudFront's origin response timeout (about 60 s) has the same problem, so gateway. and connect. skip CloudFront and use WAF on the ALB | Proposed |
| 004 | Managed data services: Aurora PostgreSQL, ElastiCache (Valkey/Redis OSS), Amazon MSK | Self-run Postgres, Redis and Kafka on EKS | Multi-AZ failover, backups and patching without an ops team | Proposed |
| 005 | ClickHouse Cloud on AWS in ap-south-1 over PrivateLink | ClickHouse self-run on EC2; Amazon Redshift | AWS has no managed ClickHouse; the Database Design already uses ClickHouse; self-running it is the heaviest ops item we would take on | Proposed |
| 006 | S1 creates approvals in S3 over gRPC (`CreateApproval`); the wake-up stays Redis pub/sub plus the `apr:{id}` key | REST | Matches the Module plan's communication table and shares the buf-generated contracts | Accepted |
| 007 | In customer-hosted mode, upstream credentials stay in the customer's Secrets Manager or Kubernetes secrets; S4 stores only a reference | Send encrypted credentials to the customer's gateway, as in SaaS | The point of self-hosting is that secrets never leave the customer; it also removes us from their credential audit scope | Proposed |
| 008 | Docker Compose for local development and single-VM pilots; Helm on EKS for staging, production and customer clusters | Compose only for v1 | Resolves the Module plan's open question; EKS is needed for 3-AZ production anyway | Proposed |
| 009 | Grafana observability stack: OpenTelemetry Collector, Amazon Managed Prometheus, Loki and Tempo on EKS backed by S3, Pyroscope (P2), Amazon Managed Grafana | CloudWatch Logs and X-Ray; Grafana Cloud; fully self-run Grafana and Mimir | One Grafana for metrics, logs, traces and profiles with click-through from a slow request to its trace and logs; S3-backed storage is cheap; open standards also work for customer-hosted gateways and on another cloud. Managed Prometheus and Grafana remove the two heaviest parts to run | Proposed |
| 010 | One region (ap-south-1, 3 AZs) with backup and restore to ap-south-2 | Active-active across two regions | Keeps data in India and cost low for v1; the customer-hosted gateway already rides through a SaaS region outage | Proposed |

## 11. Risks, open questions and phasing

The biggest technical risk is the Python policy engine on a 50 ms live-path budget; the biggest operating risk is one person running EKS, MSK and two language runtimes.

### Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| S2 (Python) misses the 50 ms budget | Calls fall to fail mode; gateway overhead target missed | Worker processes behind gRPC, precompiled patterns, text cap, latency tests from week 3; fallback moves SQL and pattern checks into S1 |
| Too much infrastructure for a small team | Slow releases, missed alarms | Managed services (ADR-004, 005, 009), one Terraform and Helm path, staging that mirrors prod |
| MSK and NAT cost before revenue | High fixed monthly bill | Start with the smallest MSK brokers; staging uses one NAT; review with Cost Explorer monthly |
| Customer-hosted gateway version drift | Old gateways run old rules or contracts | Config bundles carry a minimum gateway version; the dashboard shows each gateway's version; support window of two minor releases |
| Region outage in ap-south-1 | SaaS gateway down | Backups in ap-south-2; customer-hosted gateways keep serving; active-active later if customers require it |
| ClickHouse Cloud as a third-party dependency | Insights and replay outage | Ledger and live path do not depend on it; raw events rebuildable from Kafka within 30 days |

### Open questions

- Confirm the proposed v1 targets in section 1 (gateway overhead, availability, scale) before the week-3 latency tests.
- Gateway registration flow for the customer-hosted mode (who issues the client certificate, and from which dashboard screen) needs a UI and API addition when P2 starts.
- Whether larger customers want their SaaS data in a dedicated database, not only filtered by workspace.

### Phasing

| Phase | Infrastructure added | Matches |
| --- | --- | --- |
| P0 · v1 | Local Compose; one AWS account plus a staging account; EKS, Aurora, ElastiCache, MSK, S3, KMS; S1–S5 and S6 live feed, cost and alerts on ClickHouse Cloud; LLM proxy egress through the NAT gateways; KMS-signed daily checkpoints and audit export; CloudFront, WAF, ALB; metrics, logs, traces, SLO alerting and the synthetic agent check | Module plan P0, including the former P1 items moved into v1 on 24 Nov 2026 |
| P2 · Later | Customer-hosted gateway: connector, `connect.vetoflux.dev` ingest, signed config bundles, public Helm chart and Compose bundle; replay workers; Pyroscope profiles; ap-south-2 restore drills | Module plan P2 |
