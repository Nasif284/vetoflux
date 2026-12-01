---
paths:
  - "apps/**"
---
# Clean Architecture (every service)

## The dependency rule
Source code dependencies point inward only:

  main (composition root) → interface + infrastructure → application → domain

- `domain/` — entities, value objects, domain services, domain errors. Pure code.
  Imports only other domain code and `packages/errors`. No framework, no ORM, no I/O,
  no clock (time is passed in), no logger, no env.
- `application/` — use cases (one class or function per use case, one public `execute`),
  input/output DTOs, and ports (interfaces) for everything the use case needs from outside:
  repositories, cache, event publisher, clock, id generator, KMS signer, notifier.
  Imports domain + `packages/errors` + contract types from `packages/events`/`packages/proto`.
  No Fastify, NestJS, Prisma, Redis, Kafka or SDK imports.
- `interface/` (inbound adapters) — HTTP routes and JSON schemas, gRPC handlers, Kafka
  consumers, Slack handlers, CLI. Parse and validate input → call one use case → map the
  result or error to the wire format. No business rules here.
- `infrastructure/` (outbound adapters) — implementations of ports: Prisma/SQL repositories,
  Redis, Kafka producers, KMS, Slack client, HTTP clients, ClickHouse. Map persistence rows
  to domain objects; ORM/driver types never leave this folder.
- `main.ts` / `container.ts` (Python: `main.py`) — the only place that knows concrete
  classes. Builds adapters, injects them into use cases, starts the server/consumer.

## Conventions
- Ports are named for what the use case needs (`ApprovalStore`, `VerdictClient`),
  defined in `application/ports/`, implemented as `infrastructure/.../PrismaApprovalStore`.
  No generic `Repository<T>` base classes.
- Use cases return a result or throw a domain/application error from `packages/errors`;
  inbound adapters translate errors to HTTP status / JSON-RPC code / gRPC status.
- Entities protect their invariants (private constructor + factory, no public setters).
  Value objects are immutable and validated on creation (e.g. `WorkspaceId`, `Micros`,
  `ArgsFingerprint`, `ApiKeyHash`).
- One use case per file: `application/use-cases/consume-approval.ts`.
- Tests: domain and use cases are unit-tested with in-memory fakes of the ports
  (`test/fakes/`); infrastructure gets integration tests with Testcontainers; interface gets
  thin tests through `fastify.inject` / gRPC test client.
- Hot path (S1, S2): same layers, but wire by hand in the composition root (no DI container
  lookups per request), keep use cases allocation-light, and fail closed in the use case,
  not in the adapter.

## Enforced by
- TypeScript: `pnpm depcruise` (`.dependency-cruiser.cjs`) — CI fails on a wrong-way import.
- Python: `uv run lint-imports` (import-linter layers contract in `pyproject.toml`).
