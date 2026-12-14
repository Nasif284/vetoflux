# Architecture conventions

Adopted 7 Dec 2026. This is the reference for **where code goes and what it is called** in every
service. Per-service trees: `docs/architecture/service-layouts.md`. Short, enforceable rules for
the agent: `.claude/rules/architecture.md`. Checked by `pnpm depcruise` (TS) and
`uv run lint-imports` (Python).

Contents: 1 Layers · 2 Ports and adapters · 3 Folder layout · 4 Naming · 5 Wiring · 6 Errors ·
7 Tests · 8 Request flow · 9 Decisions · Appendix A: lessons from the Voymate server · Sources

---

## 1. Layers and the dependency rule

```
main (composition root) → interface + infrastructure → application → domain
```
Source code imports point **inward only**.

| Layer | Holds | May import | Must not import |
|---|---|---|---|
| `domain/` | entities, value objects, domain services (pure rules) | other domain code, `packages/errors` | frameworks, ORM, drivers, `packages/config`, logger, clock, env |
| `application/` | use cases, ports | domain, `packages/errors`, contract types from `packages/events` / `packages/proto` | interface, infrastructure, any framework, ORM, driver, DI library, `packages/config` |
| `interface/` | inbound adapters: HTTP controllers/routes, request/response schemas, presenters, gRPC handlers, Kafka consumers, jobs | application, domain | infrastructure |
| `infrastructure/` | outbound adapters: implementations of ports (Prisma, Redis, Kafka, KMS, gRPC clients), mappers | application (ports), domain | interface |
| `main.ts` / `<module>.module.ts` | wiring only: reads config, builds adapters, builds use cases, starts servers | everything | — |

Python uses `adapters/inbound/` for `interface/` and `adapters/outbound/` for `infrastructure/`.

## 2. Ports and adapters

A **port** is an interface owned by `application/` that says what a use case needs from outside,
without saying how. An **adapter** is the class in `infrastructure/` that does it with a real tool.
Use cases depend on ports; `main` decides which adapter is plugged in. Tests plug in fakes.

Two kinds of outbound port, each in its own folder:

| Kind | Folder | Name | Example | Adapter |
|---|---|---|---|---|
| Repository: save and load domain objects | `application/ports/repositories/` | ends in `Repository` | `AgentRepository` | `PrismaAgentRepository` |
| Service: any other outside tool | `application/ports/services/` | named for the job, never `...Service` | `PasswordHasher`, `Clock`, `EventPublisher`, `VerdictClient` | `Argon2PasswordHasher`, `SystemClock` |

Rules:
- A port holds only what its use cases need (Interface Segregation). Many small ports, never one
  repository per table with every method. One adapter class may implement several ports.
- Ports take and return **domain types** or small plain types declared in the port file. Never
  HTTP DTOs, Prisma types or driver types.
- No generic `BaseRepository<T>`. No `I` prefix: the port is `AgentRepository`, the adapter
  carries the technology name.
- A **domain service** (pure business rule, e.g. `BudgetPolicy`) is not a port. It lives in
  `domain/services/` and has no I/O.
- Every use case also has a **use case port** in `application/ports/use-cases/`: its input and
  result types, an interface with `execute`, and (S4) a `Symbol` token for Nest. Outer code
  (controllers, guards, jobs, presenters, other modules) depends only on that port; only wiring
  and the use case's own test import the class. `pnpm depcruise` enforces it (§9 D8).

```ts
// application/ports/use-cases/register-agent.use-case.port.ts
export interface RegisterAgentInput { /* ... */ }
export interface RegisterAgentResult { /* ... */ }
export interface RegisterAgent {
  execute(input: RegisterAgentInput): Promise<RegisterAgentResult>;
}
export const REGISTER_AGENT = Symbol("RegisterAgent");
```

```ts
// application/ports/repositories/agent.repository.port.ts
export interface AgentRepository {
  findByName(workspaceId: WorkspaceId, name: AgentName): Promise<Agent | null>;
  save(agent: Agent): Promise<void>;
}
```

## 3. Folder layout

### 3.1 The layers, split by kind
The same shape inside an S4 module and directly under `src/` in S1, S3, S5. A file's folder tells
you what it is.
```
domain/
  entities/                agent.entity.ts
  value-objects/           agent-name.value-object.ts
  services/                budget-policy.ts            (pure rules, not ports)
application/
  use-cases/               register-agent.use-case.ts  (+ register-agent.use-case.test.ts)
  ports/
    use-cases/             register-agent.use-case.port.ts (interface, input/result, token)
    repositories/          agent.repository.port.ts
    services/              password-hasher.port.ts, clock.port.ts
interface/
  http/
    controllers/           agents.controller.ts        (NestJS, S4)
    routes/                mcp.routes.ts               (Fastify, S1/S3/S5)
    schemas/               register-agent.request.ts, agent.response.ts
    presenters/            agent.presenter.ts
  grpc/  kafka/  jobs/     other inbound adapters, only when used
infrastructure/
  <technology>/            prisma/, redis/, kafka/, grpc/, kms/, crypto/, system/ (clock, ids)
    repositories/          prisma-agent.repository.ts
    mappers/               agent.mapper.ts
    <adapter>.ts           e.g. redis/lua-rate-limiter.ts (non-repository adapters sit directly here)
```
- A sub-folder is created when its first file arrives. Only the four layer folders are kept
  with `.gitkeep`.
- Adapters are grouped by technology. No catch-all `services/`, `helpers/`, `utils/` or
  `common/` folders. A helper sits beside its only user, or moves to a `packages/*` library.
- When one folder passes ~10 files, group it by feature inside, e.g.
  `application/use-cases/llm-proxy/`.

### 3.2 Per service
| Service | Shape |
|---|---|
| S4 control-plane (NestJS, many bounded contexts) | **module first**: `src/modules/<module>/` with §3.1 inside, plus `<module>.module.ts` and `index.ts`; `src/shared/` for cross-module plumbing; `src/main.ts` |
| S1 edge-gateway, S3 approvals, S5 audit-ledger | **layer first**: §3.1 directly under `src/`; `src/main.ts` (S5: `main-writer.ts`, `main-api.ts`) |
| S2 policy-engine, S6 insights (Python) | layer first: `domain/`, `application/`, `adapters/inbound/`, `adapters/outbound/`, `main*.py`, same sub-folders by kind |
| dashboard | `features/<feature>/`, `shared/`, `app/` (no business logic) |

### 3.3 S4 modules
- A module's `index.ts` exports its use case ports only (interface and token, never the class).
  Another module imports **only** that `index.ts`, never its domain, ports, adapters or tables.
- `src/shared/` holds technical plumbing used by several modules, split by layer so the same rules
  apply: `shared/infrastructure/prisma/prisma-client.ts`, `shared/interface/http/error-filter.ts`.
  No business logic; `shared/` never imports `modules/`. Code used by several services goes to
  `packages/`.
- One narrow exception (decided 9 Dec 2026, spec s4-workspaces Q2): value objects that several
  modules must validate the same way live in `src/shared/domain/value-objects/` (`EmailAddress`,
  `TokenHash`, `UserId`). Copies could drift, and a module's `index.ts` exports use case ports only.
  Only pure, rule-carrying value objects go there; entities and business rules never do. System
  adapters used by several modules (`SystemClock`, `UuidV7IdGenerator`,
  `RandomOpaqueTokenFactory`) live in `src/shared/infrastructure/`; each module still declares its
  own port.

## 4. Naming

Files are kebab-case. The suffix says the role.

| Role | Folder | File | Exported name |
|---|---|---|---|
| Entity | `domain/entities/` | `agent.entity.ts` | `Agent` |
| Value object | `domain/value-objects/` | `agent-name.value-object.ts` | `AgentName` |
| Domain service | `domain/services/` | `budget-policy.ts` | `BudgetPolicy` |
| Use case port | `application/ports/use-cases/` | `register-agent.use-case.port.ts` | `RegisterAgent`, `RegisterAgentInput`, `RegisterAgentResult`, `REGISTER_AGENT` |
| Use case | `application/use-cases/` | `register-agent.use-case.ts` | `RegisterAgentUseCase` (and its `…Settings`) |
| Repository port | `application/ports/repositories/` | `agent.repository.port.ts` | `AgentRepository` |
| Service port | `application/ports/services/` | `password-hasher.port.ts` | `PasswordHasher` |
| Controller (Nest) | `interface/http/controllers/` | `agents.controller.ts` | `AgentsController` |
| Routes (Fastify) | `interface/http/routes/` | `mcp.routes.ts` | `registerMcpRoutes()` |
| Request / response schema | `interface/http/schemas/` | `register-agent.request.ts`, `agent.response.ts` | `RegisterAgentRequest`, `AgentResponse` |
| Presenter | `interface/http/presenters/` | `agent.presenter.ts` | `toAgentResponse()` |
| gRPC handler / consumer / job | `interface/grpc/`, `kafka/`, `jobs/` | `approvals.grpc.ts`, `audit.consumer.ts`, `expire-approvals.job.ts` | |
| Repository adapter | `infrastructure/<tech>/repositories/` | `prisma-agent.repository.ts` | `PrismaAgentRepository` |
| Other adapter | `infrastructure/<tech>/` | `argon2-password-hasher.ts` | `Argon2PasswordHasher` |
| Mapper | `infrastructure/<tech>/mappers/` | `agent.mapper.ts` | `AgentMapper` |
| Nest module | module root | `agents.module.ts` | `AgentsModule` |
| Fake | `test/fakes/...` | `in-memory-agent.repository.ts`, `fixed-clock.ts` | `InMemoryAgentRepository` |
| Unit / integration / e2e test | see §7 | `*.test.ts`, `*.int.test.ts`, `*.e2e.test.ts` | |

Use case names are verb + noun (`RegisterAgent`, `ConsumeApproval`). Input and result types live
in the use case port file; HTTP shapes live in `interface/http/schemas/`.

Python: same roles and folders, snake_case modules without suffixes
(`application/use_cases/evaluate_call.py`, `application/ports/repositories/bundle_repository.py`).
Ports are `typing.Protocol` classes; domain types are frozen dataclasses.

## 5. Wiring (dependency injection)

- Use cases and adapters are plain classes. They receive what they need through the constructor
  and never read config, env or a DI container themselves.
- **S1, S3, S5:** wired by hand in `main.ts`. No DI library. On the hot path this also means no
  container lookup per request.
- **S4:** Nest's container, used **only** in `<module>.module.ts`. Use cases carry no Nest
  decorators; the module builds them with `useFactory`. Port tokens are `Symbol`s declared in the
  module file. Use cases are provided under their port's `Symbol` token; controllers inject them
  with `@Inject(REGISTER_AGENT)` and type them with the port interface.
- Config is loaded once through `packages/config` in `main` and passed in as plain values
  (e.g. `refreshTtlSeconds`).

The apps compile with `erasableSyntaxOnly`, so constructor parameter properties
(`constructor(private readonly x: X)`) are not allowed. Declare fields and assign them:

```ts
// application/use-cases/register-agent.use-case.ts
export class RegisterAgentUseCase implements RegisterAgent {
  readonly #agents: AgentRepository;
  readonly #clock: Clock;

  constructor(deps: { agents: AgentRepository; clock: Clock }) {
    this.#agents = deps.agents;
    this.#clock = deps.clock;
  }

  async execute(input: RegisterAgentInput): Promise<RegisterAgentResult> { /* ... */ }
}

// main.ts (S1/S3/S5)
const registerAgent: RegisterAgent = new RegisterAgentUseCase({
  agents: new PrismaAgentRepository(prisma),
  clock: new SystemClock(),
});

// agents.module.ts (S4)
const AGENT_REPOSITORY = Symbol("AgentRepository");
const CLOCK = Symbol("Clock");
// providers: [
//   { provide: AGENT_REPOSITORY, useClass: PrismaAgentRepository },
//   { provide: CLOCK, useClass: SystemClock },
//   { provide: REGISTER_AGENT,
//     useFactory: (agents: AgentRepository, clock: Clock): RegisterAgent =>
//       new RegisterAgentUseCase({ agents, clock }),
//     inject: [AGENT_REPOSITORY, CLOCK] },
// ]
```

## 6. Errors

- Domain and application code report failures with a **code from `packages/errors`**
  (`catalog.yaml` → `ERROR_CODES`). They never know HTTP status, JSON-RPC codes or gRPC status.
- One error mapper per inbound adapter turns a code into the wire format: HTTP status, JSON-RPC
  (`-32002` + `approval_id` for held calls) or gRPC status. Unknown errors map to a generic
  internal error, and in S1/S2 to **BLOCK** (fail closed).
- Open item: `packages/errors` has only `VetofluxError` today, which needs a `requestId` the domain
  does not have. The first task that throws from the domain adds a domain error type to
  `packages/errors` (its own spec).

## 7. Tests

Placed by kind of test.
```
apps/<app>/
  src/**/<name>.test.ts        UNIT tests, beside the file they test. No I/O; ports are faked.
  test/                        never imported by production code in src/
    fakes/                     in-memory port fakes, split like the ports:
      repositories/              in-memory-agent.repository.ts
      services/                  fixed-clock.ts, fake-password-hasher.ts
                               (S4: fakes/<module>/repositories/..., fakes/<module>/services/...)
    builders/                  test data builders: anAgent().withName("x").build()
    integration/               <name>.int.test.ts: adapters against real Postgres/Redis/Kafka
                               (Testcontainers via packages/testkit); paths mirror src/infrastructure
    e2e/                       <name>.e2e.test.ts: the whole app via fastify.inject or the Nest
                               testing module
```
- Unit tests sit beside the file: they move with it, a missing test is visible, imports stay short
  (the Vitest/Jest/NestJS default). Slow tests and test support live in `test/`, so `src/` holds
  what ships plus its unit tests.
- Suffix `.test.ts`, never `.spec.ts` (that word means `docs/specs/` here).
- Which layer gets which test: domain and use cases → unit tests with fakes; infrastructure →
  integration tests; interface → thin tests through `fastify.inject` / the Nest testing module.
- Each app's `tsconfig.json` includes `src` and `test`, so fakes are typechecked.
- Vitest, added to an app with its first test: one `vitest.config.ts` with two projects, `unit`
  (`src/**/*.test.ts`, run by `test`) and `integration` (`test/integration/**`, `test/e2e/**`, run
  by `test:integration`).
- Python (pytest convention): tests outside the package, mirroring its path:
  `tests/unit/application/use_cases/test_evaluate_call.py`, `tests/integration/...`, `tests/fakes/`.
- Test behaviour rules (unhappy paths first, cross-tenant tests, coverage gates):
  `.claude/rules/testing.md`.

## 8. Request flow

```
HTTP request
 → interface/http     schema validates the body → build the use case input
 → application        use case: load through ports → call domain → save through ports
 → domain             rules and invariants; fails with an error code
 ← application        returns the result type
 ← interface/http     presenter → response JSON; error mapper → status code
```
`interface/` never calls `infrastructure/`; it reaches the outside world only through a use case
and the ports that use case asked for.

## 9. Decisions (7 Dec 2026)

| # | Decision | Why |
|---|---|---|
| D1 | Inbound adapters live in `interface/`, not `presentation/` | gRPC handlers, Kafka consumers and jobs "present" nothing |
| D2 | S4 is module first; S1, S3, S5, S2, S6 are layer first | S4 has many bounded contexts and Nest modules; the others are one context each |
| D3 | Role suffixes on file names (§4) | the role is clear in file trees, search results and imports |
| D4 | No use case interfaces (replaced by D8, 14 Dec 2026) | the class was the contract |
| D5 | No DI library; hand wiring, Nest container only in S4 module files | no framework in use cases; no new dependency; no per-request lookups |
| D6 | Every layer split into sub-folders by kind (§3.1) | a file's folder says what it is |
| D7 | Unit tests beside the file; fakes, builders, integration and e2e in `test/` (§7) | common Vitest/Nest practice; slow tests run separately |
| D8 | Every use case has a port in `application/ports/use-cases/` (14 Dec 2026, §2) | outer layers depend on a contract, never on the implementation; applies to every service |

## Appendix A. Lessons from the Voymate server

The Voymate server (Express + tsyringe + Prisma) was the starting reference. We kept its good
ideas: four layers, one use case per file, repositories and services behind interfaces, separate
request/response shapes, mappers in infrastructure, validation at the edge, role suffixes.

| Voymate | Here |
|---|---|
| `application/interfaces/repositories/IUserRepository` | `application/ports/repositories/user.repository.port.ts` → `UserRepository` |
| `application/interfaces/services/IHashService` | `application/ports/services/password-hasher.port.ts` → `PasswordHasher` |
| `infrastructure/database/repositories/user.repository.ts` | `infrastructure/prisma/repositories/prisma-user.repository.ts` |
| `infrastructure/services/bcrypt-hash.service.ts` | `infrastructure/crypto/argon2-password-hasher.ts` (via `packages/crypto`) |
| `infrastructure/database/mappers/user.mapper.ts` | `infrastructure/prisma/mappers/user.mapper.ts` |
| `domain/services/matching-engine.service.ts` | `domain/services/` (unchanged idea) |
| `application/interfaces/use-cases/ILogin` | `application/ports/use-cases/login.use-case.port.ts` → `Login` (D8) |
| `presentation/validators/**`, `application/dtos/**` | `interface/http/schemas/` |

What we changed, and why:
1. **Domain depended on presentation.** `domain/errors/auth.error.ts` extended
   `presentation/Errors/app.error.ts` with an HTTP status. → Error codes from `packages/errors`;
   only `interface/` maps them (§6).
2. **Use cases imported infrastructure and config.** `login.usecase.ts` imported
   `infrastructure/di/tokens` and `config/env.config`, with tsyringe decorators. → Plain classes,
   constructor injection, wiring in `main` (§5).
3. **Ports spoke in DTOs.** `IUserRepository` imported 10+ request/response DTOs, so an API change
   reached the SQL. → Ports speak domain types (§2).
4. **One huge repository.** `IUserRepository` had ~35 methods across users, onboarding, location,
   connections and settings. → Small ports per need (§2).
5. **A feature spread over eight folders** (`dtos`, `interfaces/use-cases`, `use-cases`,
   `controllers`, `routes`, `validators`, `di`, `shared/constants`). → Module first in S4; layer
   first only in single-context services (§3.2).
6. **An interface file per use case** (`ILogin`). → Kept as a use case port without the `I`
   prefix, holding the input and result types too (D8; D4 had dropped it).
7. **Catch-all folders** (`infrastructure/services/` with ~30 unrelated adapters, `shared/helpers/`),
   `process.env` read in controllers, mixed spellings (`responce`, `reposetory`, `usercase`). →
   Technology folders, config only in `main`, fixed names (§3, §4).

## Sources
- Robert C. Martin, *Clean Architecture* (2017): the dependency rule; "Screaming Architecture".
- Alistair Cockburn, Hexagonal Architecture (Ports and Adapters), as summarised by Herberto Graça:
  https://herbertograca.com/2017/09/14/ports-adapters-architecture/
- Herberto Graça, "DDD, Hexagonal, Onion, Clean, CQRS… how I put it all together":
  https://herbertograca.com/2017/11/16/explicit-architecture-01-ddd-hexagonal-onion-clean-cqrs-how-i-put-it-all-together/
- Herberto Graça, "Reflecting architecture and domain in code":
  https://herbertograca.com/2019/06/05/reflecting-architecture-and-domain-in-code/
- Domain-Driven Hexagon (TypeScript/NestJS reference layout and suffixes):
  https://github.com/Sairyss/domain-driven-hexagon
- Tom Hombergs, *Get Your Hands Dirty on Clean Architecture*, ch. 4 "Organizing by feature".
- Vaadin docs, package by feature vs by layer:
  https://vaadin.com/docs/v25/building-apps/architecture/packages
