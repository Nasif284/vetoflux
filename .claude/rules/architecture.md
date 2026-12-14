---
paths:
  - "apps/**"
---
# Clean Architecture (every service)

Full reference with examples: `docs/architecture/conventions.md`. Per-service trees:
`docs/architecture/service-layouts.md`. Read the relevant section before creating a file.

## Dependency rule
Imports point inward only: `main` → `interface` + `infrastructure` → `application` → `domain`.
- `domain/`: entities, value objects, domain services. Imports only domain and
  `packages/errors`. No framework, ORM, driver, I/O, clock, logger, env or `packages/config`.
- `application/`: use cases and ports. Imports domain, `packages/errors`, contract types from
  `packages/events`/`packages/proto`. No framework, ORM, driver, DI library or `packages/config`.
- `interface/` (Python: `adapters/inbound/`): validate input with a schema → call one use case →
  map result or error to the wire. No business rules. Never imports `infrastructure/`.
- `infrastructure/` (Python: `adapters/outbound/`): implements ports; maps rows ↔ domain with
  mappers. ORM/driver types never leave it. Never imports `interface/`.
- `main.ts` / `<module>.module.ts` / `main*.py`: the only code that knows concrete classes and
  reads config.

## Where files go
| What | Folder | File |
|---|---|---|
| Entity / value object / domain service | `domain/entities/`, `domain/value-objects/`, `domain/services/` | `agent.entity.ts`, `agent-name.value-object.ts`, `budget-policy.ts` |
| Use case port | `application/ports/use-cases/` | `register-agent.use-case.port.ts` → interface `RegisterAgent`, input/result types, token `REGISTER_AGENT` |
| Use case | `application/use-cases/` | `register-agent.use-case.ts` → class `RegisterAgentUseCase implements RegisterAgent` |
| Repository port (save/load data) | `application/ports/repositories/` | `agent.repository.port.ts` → `AgentRepository` |
| Service port (any other outside tool) | `application/ports/services/` | `password-hasher.port.ts` → `PasswordHasher` |
| Controller / routes | `interface/http/controllers/` (Nest), `interface/http/routes/` (Fastify) | `agents.controller.ts`, `mcp.routes.ts` |
| Request / response schema, presenter | `interface/http/schemas/`, `interface/http/presenters/` | `register-agent.request.ts`, `agent.response.ts`, `agent.presenter.ts` |
| Other inbound adapters | `interface/grpc/`, `interface/kafka/`, `interface/jobs/` | `approvals.grpc.ts`, `audit.consumer.ts`, `expire-approvals.job.ts` |
| Adapter | `infrastructure/<tech>/repositories/` or `infrastructure/<tech>/` | `prisma-agent.repository.ts`, `argon2-password-hasher.ts` |
| Mapper | `infrastructure/<tech>/mappers/` | `agent.mapper.ts` |
| Fake / builder | `test/fakes/repositories/`, `test/fakes/services/`, `test/builders/` (app root) | `in-memory-agent.repository.ts`, `fixed-clock.ts` |

- S4 is **module first**: `src/modules/<module>/` holds the layers, plus `<module>.module.ts` and
  `index.ts` (exports use case ports only: interface and token, never the class). Other modules
  import only that `index.ts`. `src/shared/` holds cross-module plumbing split by layer and never
  imports `modules/`.
- S1, S3, S5 and the Python services are **layer first**: the layers sit directly under `src/`.
- Create a sub-folder when its first file arrives. No catch-all `services/`, `helpers/`, `utils/`
  or `common/` folders: group adapters by technology; put a helper beside its only user.
- Python: same folders, snake_case modules without suffixes (`use_cases/evaluate_call.py`).

## Ports
- Named for what the use case needs. Repository ports end in `Repository`; service ports are named
  for the job (`Clock`, `VerdictClient`), never `...Service`. No `I` prefix. The adapter carries
  the technology name (`PrismaAgentRepository`).
- Small: only the methods their use cases call. No generic `BaseRepository<T>`, no
  one-repository-per-table with every method.
- Take and return domain types or plain types declared in the port file. Never HTTP DTOs, Prisma
  or driver types.
- Every use case has a use case port (`ports/use-cases/<name>.use-case.port.ts`) with its input and
  result types, an `execute` interface and a `Symbol` token. Outer code (controllers, guards, jobs,
  presenters, other modules) imports only the port; only wiring and its own test use the class.

## Use cases and domain
- One use case per file, one public `execute(input)`. Input and result types live in its port.
- Plain classes: dependencies through the constructor (`constructor(deps: {...})`, private `#`
  fields; parameter properties are not allowed under `erasableSyntaxOnly`). No decorators, no
  config or env reads.
- Entities protect their invariants (private constructor + factory, no public setters). Value
  objects are immutable and validated on creation (`WorkspaceId`, `Micros`, `ArgsFingerprint`).
- Failures use codes from `packages/errors`. HTTP / JSON-RPC / gRPC status is decided only in
  `interface/` by one error mapper. Unknown errors in S1/S2 map to BLOCK.

## Wiring
- S1, S3, S5: by hand in `main.ts`; no DI library, no per-request container lookups.
- S4: Nest container only in `<module>.module.ts`; use cases built with `useFactory`; port tokens
  are `Symbol`s in the module file; use case tokens live in the use case port, and controllers
  inject the port (`@Inject(REGISTER_AGENT) registerAgent: RegisterAgent`).
- Hot path (S1, S2): allocation-light use cases; fail closed in the use case, not the adapter.

## Tests
Unit tests beside the file (`*.test.ts`) with fakes from `test/fakes/`. Adapters get
`test/integration/*.int.test.ts` (Testcontainers); the whole app gets `test/e2e/*.e2e.test.ts`.
Python: `tests/unit/`, `tests/integration/`, `tests/fakes/`. Details: `.claude/rules/testing.md`.

## Enforced by
- TypeScript: `pnpm depcruise` (`.dependency-cruiser.cjs`). CI fails on a wrong-way import.
- Python: `uv run lint-imports` (import-linter contracts in `pyproject.toml`).
