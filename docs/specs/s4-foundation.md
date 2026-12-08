# Spec · s4-foundation

Status: APPROVED 7 Dec 2026; open questions in §11 still to answer · Branch: `feat/s4-sign-in` (same task, first PR) ·
Planned: 7 Dec 2026
Source: `docs/plan/timeline.md` Week 1, Days 1–2 ("S4 (TypeScript, NestJS) sign-in …"). This
task starts `apps/control-plane`, so the base every S4 module builds on is planned here first.
`docs/specs/s4-sign-in.md` depends on this spec.

**Goal:** a NestJS-on-Fastify app shell for S4 that starts from one validated config, logs only
through the redacting logger with a request ID on every line, validates every input, answers
every error in the api.md shape, denies every route unless it is explicitly public or
authenticated, reports health and readiness, shuts down cleanly, and gives every later module
the same structure, DI conventions and test harness.

**Out of scope:** any business endpoint or table; sign-in, tokens and roles
(`s4-sign-in.md`); Redis, Kafka and pg-boss clients (they arrive with the first module that uses
them); rate limiting (WAF at the edge, HLD §7); `Idempotency-Key` handling; OpenTelemetry tracing
(HLD §9, later); Dockerfile, Helm and deployment.

---

## 1. Human-review zones

| Path | Why |
|---|---|
| `apps/control-plane/src/shared/interface/http/guards/` | Deny-by-default authentication and workspace-access guards. A review zone in CLAUDE.md and CODEOWNERS (F14, sign-in Q1) |
| `apps/control-plane/package.json`, `pnpm-workspace.yaml`, lockfile | CODEOWNERS: new dependencies, scripts |
| `apps/control-plane/prisma/migrations/` | Only if F11 puts the database logins in a migration |
| `packages/errors/` | Not a zone. Changed here (new codes, `details`, `DomainError`) |

Steps that touch a zone are marked **[HRZ]**.

## 2. Contracts touched

Quoted from `docs/plan/api.md`, "Conventions":
- Base URL: "Control Plane (S4) | `api_url` + `/api/v1`".
- Error shape: `{ "code": "VF_NOT_FOUND", "message": "…", "rule_id": null, "request_id": "…", "retryable": false }`.
  "`code` is stable and meant for programs; `message` is for people; `retryable` tells the client
  whether trying again can help."
- "400 | `VF_VALIDATION_FAILED` | Body or query fails validation (`details` lists fields)". The
  current `VetofluxError.toJSON()` has no `details` (F2).
- "Every row also returns the common errors from Conventions (401, 403, 400, 429, 500)."
- "Versioning is in the path (`/api/v1`, `/v1/...`) … Breaking changes get a new version; old ones
  run side by side until retired."

Quoted from the HLD:
- §9: "the same ID is in every log line and every error returned to the customer."
- §8: "Health checks: liveness and readiness probes per pod."
- §7: "Every row, Redis key, Kafka message and ClickHouse row carries the workspace ID; every
  query filters by it". "Each service has its own database login".

From `docs/plan/db/conventions.txt`: "`s4_app` | vf_control | Read and write its tables | …
bypass row-level security" (cannot); "Running services never own their tables. Owners can bypass
row-level security, so only the migrator login owns them."

Endpoints added by this spec (outside `/api/v1`, F9):

| Endpoint | Success | Error |
|---|---|---|
| `GET /healthz` | 200 `{ "status": "ok" }` | 503 `{ "status": "draining" }` during shutdown |
| `GET /readyz` | 200 `{ "status": "ready", "checks": { "postgres": "ok" } }` | 503 `VF_DEPENDENCY_UNAVAILABLE` with `checks` showing which dependency failed (names only) |

The `/healthz` and `/readyz` shapes mirror S1's (api.md S1 Health rows).

Error codes (`packages/errors/catalog.yaml`): `VF_INTERNAL` 500 (name to confirm, F3) and
`VF_PAYLOAD_TOO_LARGE` 413 (named in api.md for S1). No proto, Kafka event or Redis key. No tables
except what F11 decides about logins.

## 3. File tree and what each file does

Paths relative to `apps/control-plane/`. A sub-folder is created only when its first file
arrives (conventions §3.1). This tree is what exists after this spec.

```
apps/control-plane/
  package.json                 scripts: build, start, typecheck, lint, test, test:integration,
                               (openapi, F12)
  tsconfig.json                typecheck src + test; legacy decorators on (F1)
  tsconfig.build.json          emits src/ to dist/ (F1)
  vitest.config.ts             two projects: unit, integration (conventions §7)
  prisma/
    schema/                    one schema split into files by table group (F21)
      main.prisma              datasource + generator only; each group's file arrives with its
                               first table (identity.prisma, workspaces.prisma, agents.prisma,
                               upstreams.prisma, policies.prisma, publishing.prisma)
    migrations/                one ordered history for the whole vf_control database
  src/
    main.ts                    bootstrap only: load config, createApp, listen
    app.factory.ts             createApp(config, overrides?): builds and configures the Nest app
                               without listening. Used by main.ts and every e2e test
    app.module.ts              AppModule.forRoot(config, logger): global modules, feature modules,
                               APP_PIPE, APP_FILTER, APP_GUARD providers
    modules/
      health/                  the reference module: every layer, the smallest possible
        application/
          use-cases/check-readiness.use-case.ts       CheckReadiness: probes each dependency
                                                      with a timeout, returns per-check status
          ports/services/dependency-probe.port.ts     DependencyProbe { name; check(): Promise<void> }
        infrastructure/
          prisma/prisma-dependency-probe.ts           PrismaDependencyProbe: SELECT 1
        interface/http/
          controllers/health.controller.ts            HealthController: /healthz, /readyz (@Public)
          schemas/readiness.response.ts               ReadinessResponse
        health.module.ts                              HealthModule: tokens, adapters, use case
        index.ts                                      exports CheckReadiness
    shared/
      infrastructure/
        config/
          control-plane-config.ts    controlPlaneConfigSchema (packages/config fields) and
                                     the ControlPlaneConfig type
          config.module.ts           ConfigModule.forRoot(config): global; provides CONFIG
        logging/
          logger.module.ts           LoggerModule.forRoot(logger): global; provides LOGGER
          pino-nest-logger.ts        PinoNestLogger implements Nest's LoggerService over
                                     packages/logger, so Nest's own messages are redacted too
        prisma/
          prisma.module.ts           PrismaModule: provides PRISMA_CLIENT; $disconnect on shutdown
          prisma-client.ts           createPrismaClient(databaseUrl) as the s4_app login
          rls-context.ts             withUser / withWorkspace: one transaction, set_config(…, true)
          database-role.check.ts     refuses to start when connected as a table owner or a role
                                     that can bypass RLS (F11)
        system/
          uuidv7.ts                  newUuidV7(): request IDs and, later, entity IDs (F19)
      interface/http/
        filters/
          error-response.mapper.ts   toErrorResponse(error, requestId) → { status, body }: the
                                     single mapping from any thrown value to the api.md shape
          error.filter.ts            GlobalErrorFilter (@Catch()): uses the mapper, logs
                                     unknown errors with their stack
        pipes/
          validation.pipe.ts         createValidationPipe(): class-validator options (§4.6)
        guards/
          authentication.guard.ts    AuthenticationGuard (global): every route needs a valid
                                     bearer token unless @Public(). Declares RequestAuthenticator
                                     and Principal
          workspace-access.guard.ts  WorkspaceAccessGuard (global): a route with a {ws} parameter
                                     must declare an action and pass WorkspaceAuthorizer
          deny-all.authenticators.ts DenyAllRequestAuthenticator, DenyAllWorkspaceAuthorizer:
                                     the bindings until s4-sign-in replaces them (fail closed)
          route-policy.check.ts      at startup: every {ws} route declares a known action, no
                                     route is both @Public and workspace-scoped
        decorators/
          public.decorator.ts        @Public()
          require-workspace-action.decorator.ts   @RequireWorkspaceAction(action)
          current-principal.decorator.ts          @CurrentPrincipal() parameter decorator
        hooks/
          request-context.hook.ts    onRequest: request ID, child logger bound to it,
                                     x-request-id response header
          request-logging.hook.ts    onResponse: one line per request (method, route pattern,
                                     status, duration, request_id); never URL query, headers, body
          security-headers.hook.ts   onRequest: fixed response headers (§4.5, F5)
  test/
    builders/
      config.builder.ts            aConfig().with({ … }).build(): a valid ControlPlaneConfig
      test-app.builder.ts          aTestApp().withAuthenticator(fake).withLogDestination(d)
                                   .build() → createApp(...) for e2e tests, Fastify inject ready
    fakes/
      shared/services/
        fake-request-authenticator.ts   accepts listed tokens only
        fake-workspace-authorizer.ts    allow-list of (user, workspace, action)
        captured-log-destination.ts     collects log lines for assertions
      health/services/
        fake-dependency-probe.ts        ok, failing or hanging on demand
    integration/
      global-setup.ts                  starts one Postgres container for the integration project
      shared/prisma/rls-context.int.test.ts
      shared/prisma/database-role.check.int.test.ts
      health/prisma/prisma-dependency-probe.int.test.ts
    e2e/
      foundation.e2e.test.ts           errors, validation, guards, headers, CORS, logging
      health.e2e.test.ts               readiness and shutdown
      fixtures/                        test-only controllers used to exercise the globals
```

Notes:
- **`hooks/` instead of `interceptors/`.** Nest interceptors run after guards and do not see
  unknown routes, so a request rejected by a guard or answered 404 would not be logged. Fastify
  hooks see every request. `interceptors/` is created only when a module needs one.
- **`shared/` never imports `modules/`** (depcruise `shared-not-modules`). The guards depend on
  `RequestAuthenticator` and `WorkspaceAuthorizer`, two small structural interfaces declared in the
  guard files. `app.module.ts` binds them (deny-all now, identity use cases in `s4-sign-in.md`).
- **Shared tokens** (`CONFIG`, `LOGGER`, `PRISMA_CLIENT`, `REQUEST_AUTHENTICATOR`,
  `WORKSPACE_AUTHORIZER`) are `Symbol`s exported from the module file that provides them. Module
  port tokens stay private to their `<module>.module.ts` (conventions §5).

## 4. Design

### 4.1 `main.ts` and `createApp()`

`main.ts` is the only file that reads `process.env`:

```ts
import { loadConfig } from "@vetoflux/config";
import { createApp } from "./app.factory.ts";
import { controlPlaneConfigSchema } from "./shared/infrastructure/config/control-plane-config.ts";

const config = loadConfig(controlPlaneConfigSchema, process.env);
const app = await createApp(config);
await app.listen({ host: config.HOST, port: config.PORT });
```

`createApp(config, overrides = {})` in `app.factory.ts`, in this order:
1. `createLogger({ service: "control-plane", level: config.LOG_LEVEL, extraRedactPaths, destination: overrides.logDestination })`.
2. `new FastifyAdapter({ … })` with the §4.4 options.
3. `NestFactory.create(AppModule.forRoot(config, logger, overrides), adapter, { bufferLogs: true, abortOnError: false })`.
   `abortOnError: false`: a DI error throws, so `main` exits with code 1 and a logged reason
   instead of Nest calling `process.abort()`.
4. `app.useLogger(new PinoNestLogger(logger))`.
5. Fastify plugins and hooks in the §4.5 order.
6. `app.setGlobalPrefix("api/v1", { exclude: ["healthz", "readyz"] })`.
7. (Changed 8 Dec 2026) no `enableShutdownHooks()`: `main.ts` owns SIGTERM/SIGINT. Nest's
   handler re-raises the signal after `close()`, so the process would die by signal instead of
   exiting 0, and two handlers would close twice. `main` arms the grace deadline, then `app.close()`
   (which runs every Nest shutdown hook).
8. `await app.init()`, then `checkRoutePolicy(app)` and `checkDatabaseRole(prisma)`. Either can
   refuse to start.

`overrides` lets tests swap the authenticator, the workspace authorizer, the log destination and
dependency probes. It never turns off a guard, the filter or the pipe.

### 4.2 `AppModule` and how feature modules plug in

```ts
@Module({})
export class AppModule {
  static forRoot(config: ControlPlaneConfig, logger: Logger, overrides: AppOverrides): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(config), LoggerModule.forRoot(logger), PrismaModule, HealthModule],
      providers: [
        { provide: APP_PIPE, useFactory: createValidationPipe },
        { provide: APP_FILTER, useFactory: (log: Logger) => new GlobalErrorFilter(log), inject: [LOGGER] },
        { provide: REQUEST_AUTHENTICATOR, useValue: overrides.authenticator ?? new DenyAllRequestAuthenticator() },
        { provide: WORKSPACE_AUTHORIZER, useValue: overrides.authorizer ?? new DenyAllWorkspaceAuthorizer() },
        // Security: guards run in this order, so authentication always happens before the workspace check.
        { provide: APP_GUARD, useClass: AuthenticationGuard },
        { provide: APP_GUARD, useClass: WorkspaceAccessGuard },
      ],
    };
  }
}
```

A new feature module is added in three places only: its own folder, one entry in `imports`, and
(if it supplies a global binding such as the authenticator) one provider line here.

### 4.3 Module file structure (the template every module follows)

```ts
const DEPENDENCY_PROBES = Symbol("DependencyProbes");

@Module({
  imports: [PrismaModule],
  controllers: [HealthController],
  providers: [
    {
      provide: DEPENDENCY_PROBES,
      useFactory: (prisma: PrismaClient): DependencyProbe[] => [new PrismaDependencyProbe(prisma)],
      inject: [PRISMA_CLIENT],
    },
    {
      provide: CheckReadiness,
      useFactory: (probes: DependencyProbe[], config: ControlPlaneConfig) =>
        new CheckReadiness({ probes, timeoutMs: config.READINESS_TIMEOUT_MS }),
      inject: [DEPENDENCY_PROBES, CONFIG],
    },
  ],
  exports: [CheckReadiness],
})
export class HealthModule {}
```

Rules:
- Order in the file: port tokens, then `@Module` with `imports`, `controllers`, `providers`
  (adapters first, then use cases), `exports` (use cases only).
- Use cases and adapters are plain classes built in `useFactory`. They never see Nest, `CONFIG`
  or a `Secret`. The factory passes plain values, and `secret.reveal()` happens only inside a
  factory.
- Controllers and guards are the only classes Nest builds itself. They take dependencies through
  an explicit `@Inject(Token)` on each constructor parameter (F1). They assign them to `#` fields,
  because parameter properties are not allowed under `erasableSyntaxOnly`.
- `index.ts` re-exports the module's use cases (and the module class for `app.module.ts`).

### 4.4 Fastify adapter options

| Option | Value | Why |
|---|---|---|
| `bodyLimit` | `config.BODY_LIMIT_BYTES` (F6) | Small default; a route that needs more raises it on that route only |
| `trustProxy` | `config.TRUSTED_PROXY_CIDRS` (F7), `false` when `none` | Real client IP behind the ALB. Trusted by peer address, never by hop count: a hop count believes X-Forwarded-* from any peer, so a client that reaches the pod directly could forge its IP, host and protocol (Fastify 5.12 dropped numeric `trustProxy` for this reason) |
| `genReqId` | `newUuidV7()` | Always generated by the server (F8) |
| `requestIdHeader` | `false` | An inbound `x-request-id` is ignored |
| `logger` | `false` | All logging goes through `packages/logger`. Also silences Fastify's own request log, which prints the full URL with its query (an OAuth `code` would land in logs); `request-logging.hook.ts` replaces it. `disableRequestLogging` is not set: Fastify 5 deprecates it (decided 7 Dec 2026), and the e2e log scan proves no URL reaches the logs |
| `onProtoPoisoning`, `onConstructorPoisoning` | `"error"` | Stated explicitly even though it is the default: `__proto__` in JSON is rejected |
| `return503OnClosing` | `true` | New requests during shutdown get 503 |
| `requestTimeout`, `connectionTimeout`, `keepAliveTimeout` | F6 | Slow-client protection; keep-alive longer than the ALB idle timeout so the ALB never reuses a socket that Node closed |
| `forceCloseConnections` | `"idle"` | Shutdown does not wait for idle keep-alive sockets |

`x-powered-by`: Fastify and Nest's Fastify adapter do not send it. An e2e test asserts it is
absent, so a future change cannot add it silently.

### 4.5 Plugin and hook order (in `createApp`)

1. `request-context.hook.ts` (onRequest): request ID, child logger, `x-request-id` header. First,
   so every later failure has an ID.
2. `security-headers.hook.ts` (onRequest): before any route or error, so 401, 404 and 500
   responses carry the headers too. Headers: `X-Content-Type-Options: nosniff`,
   `Referrer-Policy: no-referrer`, `Cache-Control: no-store`,
   `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`,
   `Cross-Origin-Resource-Policy: same-site`, `Strict-Transport-Security: max-age=31536000;
   includeSubDomains`. A JSON API needs only these, so a small hook is planned instead of
   `@fastify/helmet` (F5).
3. `@fastify/cors`: `origin` = exactly `config.DASHBOARD_ORIGIN`, `credentials: true`, methods
   `GET, POST, PUT, PATCH, DELETE`, allowed headers `authorization, content-type,
   idempotency-key`, exposed headers `x-request-id, retry-after`, `maxAge: 600`. Before the guards,
   so a preflight `OPTIONS` is answered without authentication.
4. `@fastify/cookie`: parsing only, no signing secret (sign-in seals its own cookies through
   `packages/crypto`).
5. `request-logging.hook.ts` (onResponse).

### 4.6 Validation (`createValidationPipe()`)

Changed (8 Dec 2026, review): without `emitDecoratorMetadata` Nest cannot see a DTO class from
`@Body() body: Dto`, and the pipe passes the raw value through. Routes therefore read input only
with `@ValidBody(Dto)` / `@ValidQuery(Dto)` (`decorators/valid-body.decorator.ts`), which pass
the class as `expectedType`. `checkRequestValidation(app)` refuses to start when any route uses
plain `@Body()` or `@Query()`. Nest's body parsers are off (`bodyParser: false`): only Fastify's
JSON parser remains, so a form-encoded or multipart body (a CORS "simple" request any site can
send with cookies) is refused with 400.

`new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: true,
transform: true, transformOptions: { enableImplicitConversion: false }, stopAtFirstError: false,
validationError: { target: false, value: false }, exceptionFactory })`.
- `value: false`: the rejected value is never copied into the error, so a password or token in a
  bad request cannot come back in a response or a log.
- `exceptionFactory` throws `DomainError("VF_VALIDATION_FAILED", …, { details })` with
  `details = [{ field: "email", rule: "isEmail" }]` (field path and rule name only, F2).
- Request schemas live in each module's `interface/http/schemas/*.request.ts`. Types come from the
  class, never a separate interface (typescript.md).
- Only `application/json` bodies are accepted. Any other content type gets `VF_VALIDATION_FAILED`
  (F3).

### 4.7 Errors (`error-response.mapper.ts`, `error.filter.ts`)

`toErrorResponse(error, requestId)` is a pure function:

| Thrown | Status | Body `code` |
|---|---|---|
| `DomainError` (code from the catalog) | `ERROR_CODES[code].http_status` | that code; `retryable` from the catalog |
| `VetofluxError` | same | same |
| Nest `NotFoundException` (unknown route) | 404 | `VF_NOT_FOUND` |
| Fastify body too large | 413 | `VF_PAYLOAD_TOO_LARGE` |
| Fastify invalid JSON, wrong content type | 400 | `VF_VALIDATION_FAILED` |
| Anything else, including a code with no `http_status` | 500 | `VF_INTERNAL`, message "Internal error" |

- The body is exactly `{ code, message, rule_id, request_id, retryable }` plus `details` for
  validation. The stack, `cause` and any internal message never reach the client.
- Unknown errors are logged at `error` with the stack through the redacting logger. Known errors
  are logged at `info` with the code only.
- If the e2e suite shows that some Fastify errors (body parsing, 404) skip the Nest filter, the
  same mapper is also installed with `setErrorHandler` and `setNotFoundHandler`, so there is still
  one mapping.
  Router errors (malformed URL, over-long path parameter) never reach Nest: Fastify's
  `frameworkErrors` answers them through the same mapper with the request ID and security
  headers, and never echoes the path (review, 8 Dec 2026).
  Found by the e2e suite (8 Dec 2026): they reach the filter, but Nest's Fastify adapter wraps a
  4xx Fastify error in an `HttpException` with the original as `cause`. The mapper reads an
  allow-listed parser code from that `cause`; no extra handlers were needed.

`packages/errors` changes:
- `DomainError` (code, safe message, optional `details`; no request ID). Domain and application
  code throw it. The filter adds the request ID (conventions §6 open item).
- Optional `details` on `VetofluxError` and its `toJSON()` (F2).
- The new codes from §2.

### 4.8 Deny-by-default guards

- `AuthenticationGuard`: if the handler or class has `@Public()`, pass. Else read
  `Authorization: Bearer <token>`. If it is missing or malformed → `VF_UNAUTHENTICATED`. Else
  `await authenticator.authenticate(token)` → `Principal { userId }` put on the request.
  Authenticator errors (`VF_TOKEN_EXPIRED`, `VF_UNAUTHENTICATED`) pass through. Anything else →
  `VF_UNAUTHENTICATED`, never allowed.
- `WorkspaceAccessGuard`: if the route has no `{ws}` parameter, pass. Else the route must have
  `@RequireWorkspaceAction(action)`; if it does not, `VF_FORBIDDEN`. Then
  `await authorizer.authorize({ userId, workspaceId, action })`. A failure or any thrown error
  denies.
- `checkRoutePolicy(app)` at startup refuses to boot when a `{ws}` route has no action, an action
  name is not in `authorizer.knownActions()`, or a route is both `@Public()` and workspace-scoped.
  A missing check fails the deploy, not a customer request.
- Until `s4-sign-in.md` binds the identity use cases, both bindings are deny-all. Every
  non-public route answers 401.
- `{ws}` parsing (the `ws_` prefix to UUID) is done by the guard with one shared function. A bad
  ID gives `VF_NOT_FOUND` (api.md: 404 "also used to hide other tenants' objects").
- Decided 7 Dec 2026: a public ID is the prefix plus the canonical lowercase UUID
  (`ws_0193a5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8b`); any other spelling is refused. The same pattern
  applies to the other prefixes in api.md.
- Decided 7 Dec 2026: `checkRoutePolicy` also refuses a route that has `@RequireWorkspaceAction`
  but no `{ws}` parameter (the decorator would otherwise do nothing).

### 4.9 Config (`control-plane-config.ts`)

Fields (packages/config kinds). Sign-in and later modules add their own fields to this one schema.

| Variable | Kind | Default |
|---|---|---|
| `HOST` | string | none (F20) |
| `PORT` | int 1–65535 | none |
| `LOG_LEVEL` | enum of `LOG_LEVELS` | `info` |
| `DATABASE_URL` | secret | none |
| `DASHBOARD_ORIGIN` | url (`https:`; `http:` only for `localhost`, F20) | none |
| `TRUSTED_PROXY_CIDRS` | `none` or comma-separated IPs/CIDRs, no `/0` | none (F7) |
| `BODY_LIMIT_BYTES` | int 1,024–4,194,304 | F6 |
| `REQUEST_TIMEOUT_MS`, `KEEP_ALIVE_TIMEOUT_MS` | int | F6 |
| `SHUTDOWN_GRACE_MS` | int | F6 |
| `READINESS_TIMEOUT_MS` | int 100–5,000 | 1,000 |

`loadConfig` already fails on missing, empty or malformed values and never prints values. The
startup log line lists the non-secret settings only, and a test proves a `Secret` prints as
`[redacted]`.

### 4.10 Logging

- One pino logger from `packages/logger`. `extraRedactPaths` for S4: `access_token`,
  `refresh_token`, `id_token`, `code`, `code_verifier`, `password_hash`, `*.access_token`, … and
  `req.headers["set-cookie"]`, `res.headers["set-cookie"]` (F17).
- `PinoNestLogger` maps Nest's `log/error/warn/debug/verbose/fatal` to pino levels, with the Nest
  context as a field.
- Per request: `request-context.hook.ts` creates `logger.child({ request_id })` and attaches it to
  the request. Controllers and the filter log through that child, so every line has `request_id`.
- `request-logging.hook.ts` writes `{ request_id, method, route, status, duration_ms }`. `route` is
  the route pattern (`/api/v1/workspaces/:ws/agents`), not the URL, so no IDs, tokens or query
  values are logged.

### 4.11 Prisma and RLS

Changed (8 Dec 2026, review): the role check counts every table (any non-system schema) whose
owner's rights the login has (`pg_has_role(current_user, relowner, 'USAGE')`), because a member
of the owning role skips RLS too. The pool has a 3 s connect timeout, so a host that drops
packets cannot hold startup or readiness for the OS TCP timeout.

- `createPrismaClient(databaseUrl)`; `PrismaModule` provides `PRISMA_CLIENT` and calls
  `$disconnect()` in `onApplicationShutdown`.
- `withUser(prisma, userId, work)` and `withWorkspace(prisma, { workspaceId, userId }, work)`: one
  interactive transaction; `SELECT set_config('app.user_id', ${userId}, true)` (and
  `app.workspace_id`) as a tagged template; then `work(tx)`. The `true` makes the setting last
  only for this transaction.
- `checkDatabaseRole(prisma)` at startup: `current_user` must not have `rolsuper` or
  `rolbypassrls`, and must not own any table in `public`. Otherwise refuse to start. RLS is only
  real when the app does not own the tables.
- If Postgres is unreachable at startup: start, report not ready (F10).
- Schema files (F21, decided): `prisma/schema/` is one Prisma schema split into one file per table
  group of `docs/plan/db/s4-control-plane.md`. `main.prisma` holds only the datasource and
  generator. A group's file is created by the task that adds its first table. Relations across
  files still need a field on both models. The Prisma config points at the folder, so it needs
  Prisma 6.7 or later (F16). `migrations/` stays one ordered history beside it.
- RLS policies, SECURITY DEFINER functions, grants and CHECKs cannot be written in `.prisma` files.
  They live as hand-written SQL in the migration that creates the table.

### 4.12 Health and shutdown

- `/healthz`: no dependencies; 200 unless shutting down.
- `/readyz`: `CheckReadiness` runs every `DependencyProbe` in parallel with
  `READINESS_TIMEOUT_MS`. Any failure or timeout → 503 `VF_DEPENDENCY_UNAVAILABLE` with check
  names only (no error text, hosts or versions).
- Shutdown on SIGTERM/SIGINT, handled in `main.ts` (not `enableShutdownHooks()`, see §4.1): readiness turns to 503 at once,
  Fastify stops accepting (`return503OnClosing`), in-flight requests finish, Prisma disconnects,
  the logger flushes. If that takes longer than `SHUTDOWN_GRACE_MS`, exit with code 1.
- Once shutdown starts, every response carries `Connection: close` (`connection-drain.hook.ts`).
  Without it, a request in flight at shutdown leaves its keep-alive socket open and `close()`
  waits the full `KEEP_ALIVE_TIMEOUT_MS` (65 s, past the 25 s grace). Found by the e2e suite.
- Fastify's default `text/plain` parser is removed: the API accepts JSON bodies only.

Review lows fixed (8 Dec 2026):
- A known error caused by a non-domain error (an authenticator that crashed) logs one `warn`
  line with `cause_type` and `cause_code` only, never the cause's message or stack.
- A request aborted by the client (Nest wraps it as a 400 with an `ECONNRESET` cause) maps to
  400, not a 500 bug. Validation `details` are capped at 20 entries.
- The route-policy check refuses a workspace ID parameter not named `:ws` (after `workspaces/`,
  or a name like `:workspaceId`) and an optional `:ws?`.
- `NestFactory.create` gets the redacting logger directly (no `bufferLogs`), so a DI error at
  startup never reaches Nest's console logger. A failed `listen` closes the app before exiting.
- `HealthModule` exports `CheckReadiness`; `@CurrentPrincipal()` exists and throws if no
  principal was set. Turbo has a `build` task that runs `generate` first.

### 4.13 Prefix and versioning
`setGlobalPrefix("api/v1")`, health excluded. No Nest URI versioning: a future v2 is a second
prefix with its own controllers, running side by side (api.md) (F13).

### 4.14 Test harness
- `vitest.config.ts` projects: `unit` = `src/**/*.test.ts` (run by `test`); `integration` =
  `test/integration/**/*.int.test.ts` and `test/e2e/**/*.e2e.test.ts` (run by `test:integration`,
  with `test/integration/global-setup.ts` starting Postgres through `startPostgres` from
  `@vetoflux/testkit/postgres` and applying migrations as the migrator with `commandMigration`;
  see docs/specs/testkit-postgres.md §4.8). Integration files run one at a time (testkit Q8).
- `aTestApp()` builds the real app through `createApp`, so e2e tests run with the real pipe,
  filter, guards, hooks and headers. Requests go through `app.inject()` (Fastify inject, no port).
- `test/e2e/fixtures/` holds small test-only controllers (public route, authenticated route,
  workspace route with and without an action, a route that throws). They are imported only by e2e
  tests. depcruise's `production-not-test-code` keeps them out of `src/`.

### 4.15 Build and run (F1)
Node's type stripping cannot run decorators, so S4 is compiled:
- Recommended: `tsc -p tsconfig.build.json` to `dist/` with `experimentalDecorators: true`,
  **no** `emitDecoratorMetadata`, and `rewriteRelativeImportExtensions: true` for the `.ts`
  imports. Constructor injection uses explicit `@Inject()`, so nothing depends on metadata and
  Vitest needs no special transform. `start` = `node dist/main.js`. Workspace packages stay
  TypeScript source, run by Node's type stripping (to prove in the spike, step 0).
- Alternative: SWC for build and tests (`@swc/core`, `unplugin-swc`), with metadata.

### 4.16 OpenAPI (F12)
CLAUDE.md: "OpenAPI from NestJS". Proposed: `@nestjs/swagger`; `pnpm --filter control-plane
openapi` builds the app with `createApp` (no listen) and writes `apps/control-plane/openapi.json`.
CI regenerates it and fails if it differs from the committed file. Swagger UI is never served.
Without the CLI plugin (which needs the SWC/tsc plugin path), every schema field needs
`@ApiProperty`. That is verbose but explicit.

## 5. Step list (one commit each)

Commit format: `<area>: <what> (spec: s4-foundation)`. **[DEP]** = needs approval in F16 first.

0. **Spike, not merged.** Throwaway branch: Nest + Fastify hello route, built with tsc per §4.15,
   explicit `@Inject`, a Vitest test of a decorated controller, and `node dist/main.js` importing
   `@vetoflux/errors` from source. The findings answer F1 and are recorded in §11.
1. **control-plane: toolchain** [HRZ: package.json] [DEP]. Nest, Fastify plugins, class-validator,
   class-transformer installed; `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`,
   scripts. A first trivial unit test so `test` runs.
2. **errors: VF_INTERNAL and VF_PAYLOAD_TOO_LARGE codes** with catalog tests.
3. **errors: details on VetofluxError** (F2). `toJSON` includes `details` only when set; tests.
4. **errors: DomainError** (F4). Tests first.
5. **shared: config schema** (`control-plane-config.ts`, `config.module.ts`). Tests: missing
   `DATABASE_URL` fails, `http:` origin other than localhost fails, secret prints redacted.
6. **shared: logger module and PinoNestLogger.** Tests: Nest messages go through redaction;
   `extraRedactPaths` cover the F17 keys.
7. **shared: error mapper and filter.** Tests first (§8 errors list).
8. **shared: validation pipe.** Tests first: unknown field, wrong type, value never echoed.
9. **shared: @Public and AuthenticationGuard with deny-all default** [HRZ*]. Tests first.
10. **shared: @RequireWorkspaceAction, WorkspaceAccessGuard, route-policy check** [HRZ*]. Tests
    first.
11. **shared: `newUuidV7()` (F19), request context, request logging and security header hooks.**
    Tests.
12. **shared: Prisma schema folder (`prisma/schema/main.prisma`, F21), Prisma client,
    PrismaModule, RLS context and database-role check** [DEP: prisma; containers come from
    `@vetoflux/testkit` as a devDependency, no `testcontainers` entry in control-plane] (+ [HRZ: migrations] if F11 uses a migration for logins). Integration tests.
13. **health: CheckReadiness use case** with `DependencyProbe` port, fake and unit tests.
14. **health: Prisma probe and HealthController** with integration and controller tests.
15. **app: AppModule.forRoot and createApp.** Adapter options, plugin order, prefix, globals,
    shutdown hooks, startup checks; `test/builders/` app and config builders.
16. **app: foundation e2e suite.** `foundation.e2e.test.ts` and `health.e2e.test.ts` with fixture
    controllers, including the log scan.
17. **app: main.ts.** Bootstrap only; replaces today's placeholder (whose comment names a timeline
    day, which `comments.md` forbids).
18. **openapi: generator and CI check** (only if F12 says now) [DEP: @nestjs/swagger] [HRZ:
    `.github/`].
19. Not a commit: `/review`, then `/ship-check`, then the foundation PR (the first PR of this
    task). Then continue with `s4-sign-in.md`.

[HRZ*] = auth code in `shared/`; treated as a zone (see `s4-sign-in.md` Q1).

## 6. Threat notes

| What an attacker or a buggy agent could do | Defence |
|---|---|
| A new endpoint is added without auth (the most likely mistake) | Global `AuthenticationGuard`; only `@Public()` opts out; e2e test lists every public route and fails if the list changes |
| A workspace endpoint forgets the role check | `WorkspaceAccessGuard` denies a `{ws}` route with no action; `checkRoutePolicy` refuses to start |
| Read error internals (stack, SQL, file paths) | One mapper; unknown → generic 500; stack only in the redacted log |
| Get a password or token echoed back in a validation error or log | `validationError.value: false`; `details` holds field and rule only; request log has no URL query, headers or body |
| Secrets in logs from Nest or Fastify internals | Fastify logger off; Nest uses `PinoNestLogger`; extra redact paths; e2e log scan |
| Fake `X-Forwarded-For` to forge the IP stored with sessions | `trustProxy` is a hop count from config, never `true` |
| Inject a request ID to confuse log correlation | Inbound `x-request-id` ignored; IDs are server-generated |
| Prototype pollution through JSON | Fastify rejects `__proto__` and `constructor.prototype`; `forbidUnknownValues`; no implicit conversion |
| Large or slow requests to tie up the process | Body limit, request and connection timeouts |
| Another origin calls the API with the user's cookie | CORS allows exactly the dashboard origin with credentials; no wildcard |
| Clickjacking or MIME sniffing of API responses | `frame-ancestors 'none'`, `nosniff`, `no-store` |
| RLS silently bypassed because the app connects as the owner | `checkDatabaseRole` refuses to start; integration test proves it |
| `app.user_id` / `app.workspace_id` leaking to the next request on a pooled connection | `set_config(…, true)` inside the transaction; integration test reuses a connection |
| Health endpoints leak versions or hosts | Fixed bodies with check names only; not routed publicly (F9) |
| A test override (fake authenticator) ships to production | Overrides are only accepted by `createApp`'s second argument; `main.ts` never passes one; depcruise keeps `test/` out of `src/` |

## 7. Failure behaviour

| Situation | Behaviour |
|---|---|
| Config missing or invalid | `loadConfig` throws with variable names only; process exits 1 before listening |
| DI wiring error | `abortOnError: false` → exception → exit 1 with a logged reason |
| Route policy broken (workspace route without action) | Startup refused, exit 1 |
| Connected as table owner or BYPASSRLS role | Startup refused, exit 1 |
| Postgres down at startup | Starts; `/readyz` 503; Kubernetes keeps it out of rotation (F10) |
| Postgres down later | `/readyz` 503; requests that need it → 503 `VF_DEPENDENCY_UNAVAILABLE` |
| Readiness probe hangs | Counted as failed after `READINESS_TIMEOUT_MS` |
| Authenticator or authorizer throws anything | Denied (401 / 403), never allowed |
| Unknown error in a handler | 500 `VF_INTERNAL`, generic message |
| SIGTERM | Not ready → stop accepting → finish in-flight → disconnect → exit 0; past the grace period exit 1 |

## 8. Test list (unhappy paths first)

Errors and validation (unit + e2e)
1. `unknown error returns 500 VF_INTERNAL with a generic message and no stack`
2. `a domain error code without http_status maps to 500, not 200`
3. `malformed JSON returns 400 VF_VALIDATION_FAILED in the api.md shape`
4. `a body over the limit returns 413 VF_PAYLOAD_TOO_LARGE`
5. `a non-JSON content type returns 400 VF_VALIDATION_FAILED`
6. `an unknown route returns 404 VF_NOT_FOUND in the api.md shape`
7. `an unknown body field returns 400 with details naming the field`
8. `a validation error never contains the submitted value` (sends a password-like string)
9. `a __proto__ key in the body is rejected`
10. `every error response has request_id equal to the x-request-id header`
11. `a known domain error returns its catalog status and retryable flag`

Guards
1. `a route without @Public and without a token returns 401 VF_UNAUTHENTICATED`
2. `a malformed Authorization header (Basic, empty Bearer) returns 401`
3. `with the default deny-all authenticator, a valid-looking token returns 401`
4. `an authenticator that throws a plain Error results in 401, not 500 or success`
5. `a workspace route without @RequireWorkspaceAction returns 403`
6. `the app refuses to start when a workspace route has no action`
7. `the app refuses to start when an action name is unknown`
8. `the app refuses to start when a route is @Public and workspace-scoped`
9. `an authorizer that throws results in 403`
10. `a bad ws_ id returns 404 VF_NOT_FOUND`
11. `the public routes are exactly /healthz and /readyz` (list snapshot)
12. `a @Public route works without a token`

Logging, headers, CORS
1. `no log line contains the URL query, Authorization, Cookie or the request body`
2. `the request log line has request_id, method, route pattern, status and duration_ms`
3. `Nest's own error log of an unknown error goes through redaction`
4. `an inbound x-request-id is ignored and a new UUIDv7 is returned`
5. `security headers are present on 200, 401, 404 and 500 responses`
6. `x-powered-by is absent`
7. `CORS preflight from another origin gets no Access-Control-Allow-Origin`
8. `CORS preflight from the dashboard origin allows credentials`

Config
1. `startup fails when DATABASE_URL is missing, naming the variable but no value`
2. `DASHBOARD_ORIGIN with http: is refused unless the host is localhost`
3. `TRUSTED_PROXY_CIDRS refuses a /0 range, an invalid entry and an empty value`
4. `the startup log line shows [redacted] for secrets`

Prisma and RLS (integration)
1. `startup is refused when connected as the table owner`
2. `startup is refused for a role with BYPASSRLS`
3. `withUser sets app.user_id only inside its transaction`
4. `the setting does not leak to the next transaction on the same pooled connection`
5. `withWorkspace rolls back the transaction when work throws`

Health and shutdown
1. `readyz returns 503 when the probe fails or exceeds the timeout`
2. `readyz error body names the failed check but no error text`
3. `after SIGTERM, readyz returns 503 and new requests get 503`
4. `in-flight requests finish during shutdown`
5. `Prisma disconnects on shutdown`
6. `healthz and readyz return 200 when Postgres is up`

## 9. New dependencies (each needs approval)

| Dependency | Why | Maintenance (check release dates before approving) |
|---|---|---|
| `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-fastify`, `reflect-metadata`, `rxjs` | Framework chosen in modules.md; `reflect-metadata` and `rxjs` are Nest peer dependencies | Nest team, active |
| `fastify` | Peer of `@nestjs/platform-fastify`, pinned to the major Nest supports | Fastify org, active |
| `@nestjs/testing` (dev) | Testing module for controller and e2e tests | Nest team, active |
| `class-validator`, `class-transformer` | DTO validation (typescript.md, service-layouts.md) | class-validator active with slow releases; **class-transformer has had few releases in recent years** |
| `@fastify/cors` | Credentialed CORS for one origin | Fastify org, active |
| `@fastify/cookie` | Cookie parsing for sign-in | Fastify org, active |
| `@fastify/helmet` (only if F5 says so) | Security headers | Fastify org, active |
| `prisma` (dev), `@prisma/client` (+ `@prisma/adapter-pg`, `pg` on Prisma 7) | ORM, migrations (plan) | Prisma, active |
| `@vetoflux/testkit` (dev, workspace) | Real Postgres in tests (testing.md); Testcontainers now live in `packages/testkit` (F16) | This repo |
| `uuid` (or none, F19) | UUIDv7 | Active, no dependencies |
| `@nestjs/swagger` (only if F12 says now) | OpenAPI generation | Nest team, active |
| `@swc/core`, `unplugin-swc` (only if F1 picks SWC) | Decorator metadata | SWC project, active |

## 10. Verification per step
`pnpm turbo run typecheck lint test --filter=@vetoflux/control-plane` (and `@vetoflux/errors` for
steps 2–4), `pnpm depcruise`, and `test:integration` from step 12 on. Paste results. Negative
checks by hand: a fixture route without `@Public` answers 200 only if the guard is removed (it
must answer 401); a module file importing another module's adapter fails
`no-cross-module-internals`; `shared/` importing `modules/health` fails `shared-not-modules`.

## 11. Open questions

F1. **Decided (7 Dec 2026): tsc**, as recommended in §4.15. **Build and run.** tsc to `dist/` with legacy decorators, no metadata and explicit `@Inject()`
    everywhere (recommended), or SWC with metadata? The spike (step 0) checks that Vitest's
    transform handles legacy decorators and that Node runs `dist/` with the workspace packages as
    TS source.
    **Spike result (7 Dec 2026, branch `spike/s4-build`, since deleted; Nest 12.6.3, Fastify 5.12.8,
    TS 6.0.3, Vitest 5.1.2, Node 22.23):** the tsc option works as planned.
    - Without `experimentalDecorators`, tsc rejects Nest's parameter and method decorators
      (TS1206, TS1241). With it on, typecheck passes. `emitDecoratorMetadata` is not needed.
    - `tsc -p tsconfig.build.json` with `rewriteRelativeImportExtensions` emits `./x.js` imports.
      `node dist/main.js` serves the route and imports `@vetoflux/errors` from its TS source
      (pnpm links the package outside `node_modules`, so Node's type stripping applies).
    - Vitest runs a decorated controller through `Test.createTestingModule` and Fastify `inject`
      with no SWC plugin and no `reflect-metadata` import.
    - Constructor injection with an explicit `@Inject(SYMBOL)` into a `#` field works under
      `erasableSyntaxOnly`.
    - Step 1 needs two lint changes [HRZ: lint config]: `@typescript-eslint/no-extraneous-class`
      rejects the empty `@Module` class (needs `allowWithDecorator: true`), and
      `@typescript-eslint/no-unsafe-class-instance-assignment` rejects the options literal passed
      to `NestFactory.create`.
    - Seen in passing: Nest's default handler logs a thrown error with all its fields through its
      own console logger and answers `{"statusCode":500,…}`. This confirms that `PinoNestLogger`
      and the global filter (steps 6–7) are required. Fastify's default `Keep-Alive` is 72 s (F6).
F2. **Decided (7 Dec 2026): as recommended**, optional `details: { field, rule }[]`, in
    `toJSON()` only when set. **`details` in the error shape.** api.md says validation errors list fields in `details`, but
    `VetofluxError.toJSON()` has no such field. Add an optional `details: { field, rule }[]`?
F3. **Decided (7 Dec 2026): as recommended** (`VF_INTERNAL` 500, `VF_PAYLOAD_TOO_LARGE` 413,
    unsupported content type → 400 `VF_VALIDATION_FAILED`). **Codes.** Name the 500 code (`VF_INTERNAL`?). Add `VF_PAYLOAD_TOO_LARGE` (413, from api.md's
    S1 table) to the catalog now. Unsupported content type: 400 `VF_VALIDATION_FAILED`
    (recommended) or a new 415 code?
F4. **Decided (7 Dec 2026): build it here** (taken from `/implement` after the recommendation;
    reverse if not intended). **DomainError.** Build it here (recommended, small), or as the separate spec conventions §6
    mentions?
F5. **Decided (7 Dec 2026): own hook with all six headers; S4 sends HSTS too** (defence in depth). **Security headers.** Own hook with the six headers of §4.5 (recommended, no dependency), or
    `@fastify/helmet`? Should HSTS be set here or only at CloudFront?
F6. **Decided (7 Dec 2026): as recommended.** **Limits and timeouts.** Body limit (recommended 64 KiB default; policy drafts raise it per
    route). `requestTimeout` 30 s, `keepAliveTimeout` 65 s (ALB idle default is 60 s), shutdown
    grace 25 s (Kubernetes default terminationGracePeriod is 30 s). OK?
F7. **Decided (7 Dec 2026): as recommended. Changed (8 Dec 2026, review): trust by address,** `TRUSTED_PROXY_CIDRS` (the ALB subnets; `none` locally), because a hop count trusts forwarded headers from any peer. **Proxy hops.** CloudFront → ALB → pod is 2 hops for `api.`. Confirm, per environment (local 0).
F8. **Decided (7 Dec 2026): as recommended**, server-generated only. **Request IDs.** Always server-generated UUIDv7, inbound `x-request-id` ignored (recommended)?
    W3C `traceparent` waits for the OpenTelemetry work?
F9. **Decided (8 Dec 2026): as recommended.** Bare `/healthz` and `/readyz`, `@Public`, outside `/api/v1`; readiness probes Postgres only. A failed `/readyz` lists the failed checks in the standard `details` field (`{ field: <check>, rule: "unavailable" }`), so no new error shape is needed. **Health endpoints.** `/healthz` and `/readyz` outside `/api/v1` and not routed by the public
    edge (an ALB/CloudFront path rule later)? Readiness checks Postgres only until S4 uses Redis or
    Kafka?
F10. **Decided (8 Dec 2026): start and report not ready.** `createApp` refuses only a definite role problem (`DatabaseRoleError`); when Postgres is unreachable it starts, and `PrismaDependencyProbe` runs the role check on its first successful check, so a login that bypasses RLS never turns ready. CORS takes `origin: [DASHBOARD_ORIGIN]` (a list), so other origins get no `Access-Control-Allow-Origin`; `trustProxy` is the `TRUSTED_PROXY_CIDRS` list (F7, changed after review). **Postgres down at startup.** Start and report not ready (recommended), or exit and let
     Kubernetes restart?
F11. **Decided (7 Dec 2026): init script locally (`docker/postgres/init/`, passwords from `.env`) and
     Terraform in AWS** create `s4_migrator` and `s4_app`; migrations only GRANT to existing roles. This
     replaces the monorepo-skeleton Q14 wording. Refusing to start as owner or BYPASSRLS stays as in §4.11. **Database logins.** How are `s4_app`, `s4_migrator` (and later `s4_system`) created? A
     migration must not hold passwords. Options: the Docker init script from `.env` locally and
     Terraform in AWS (recommended), or roles in a migration with passwords set separately.
     OK to refuse to start as a table owner or a BYPASSRLS role?
F12. **Decided (8 Dec 2026): later**, with the sign-in DTOs or the dashboard client, after the DTO-metadata decision; step 18 is skipped in the foundation PR. **OpenAPI.** Generate `openapi.json` now with `@nestjs/swagger` and a CI drift check (needs
     `@ApiProperty` on every field without the CLI plugin), or later when the dashboard client is
     generated (Days 6–7)? The dashboard plan expects a generated client.
F13. **Decided (8 Dec 2026): as recommended**, prefix `/api/v1` only, health excluded. **Versioning.** Global prefix `/api/v1` only, no Nest URI versioning (recommended)?
F14. **Decided (7 Dec 2026): as recommended.** `shared/interface/http/guards/` and
     `modules/identity/` are now review zones in CLAUDE.md and CODEOWNERS (replacing `src/auth/`).
     **Deny-by-default design.** Two global guards plus a startup route-policy check, with deny-all
     bindings until sign-in lands. OK? Guard files are auth code: should `shared/interface/http/guards/`
     join the review zone together with `s4-sign-in.md` Q1?
F15. **Decided (7 Dec 2026): a `packages/testkit` Postgres helper first**, in its own spec, before step 12. **Test infrastructure.** Testcontainers directly in S4 (recommended now), or a
     `packages/testkit` Postgres helper first?
F16. **Dependencies.** Approve §9 one by one, including the Prisma major (7 needs
     `@prisma/adapter-pg` + `pg`). The split schema folder (F21) needs 6.7 or later.
     **Approved so far:** Nest core/common/platform-fastify/testing, rxjs, reflect-metadata
     (step 1); `class-validator` 0.15.1 and `class-transformer` 0.5.1, pinned (7 Dec 2026, step 8;
     class-transformer's last release was Dec 2022, accepted as Nest's default); `uuid` 14.0.3,
     pinned (7 Dec 2026, step 11, F19); Prisma 7.10.1 (`prisma` dev, `@prisma/client`,
     `@prisma/adapter-pg`), `testcontainers` and `@testcontainers/postgresql` 12.2.2, all pinned
     (7 Dec 2026, step 12; npm `latest` for Prisma is an 8.0 release candidate, so not used);
     `@fastify/cors` 11.4.3 and `@fastify/cookie` 11.1.5, pinned (7 Dec 2026, step 15).
     Testcontainers moved to `packages/testkit` (spec testkit-postgres); control-plane gets only
     `@vetoflux/testkit` as a devDependency.
     **Changed 8 Dec 2026: Prisma 7.9.1, not 7.10.1.** pnpm's `trustPolicy: no-downgrade` refused
     the `prisma` CLI 7.10.0/7.10.1 (published by a token, no provenance, empty `gitHead`), while
     7.9.1 of `prisma`, `@prisma/client` and `@prisma/adapter-pg` all have GitHub Actions SLSA
     provenance; the CLI and client must match. Install scripts of `prisma` (Node version check)
     and `@prisma/engines` (engine download) are denied; the CLI fetches the schema engine on
     first use. The generated client goes to `src/generated/prisma` (git-ignored, built by
     `turbo run generate`).
F17. **Decided (7 Dec 2026): as recommended.** **Extra redact paths.** The S4 list in §4.10 through `extraRedactPaths` (recommended), or add
     them to `packages/logger` for every service?
F18. **Decided (7 Dec 2026): as recommended.** **Test builders for the app.** `test/builders/test-app.builder.ts` and `config.builder.ts`
     follow conventions §7 (no new `test/support/` folder). OK?
F19. **Decided (7 Dec 2026): `uuid` 14.0.3, pinned.** **UUIDv7.** Add `uuid` or write ~20 lines over `randomBytes` in `shared/infrastructure/system/uuidv7.ts`?
F20. **Decided (7 Dec 2026): as recommended.** **Host and local origins.** `HOST` required with no default (Kubernetes needs `0.0.0.0`,
     local should be `127.0.0.1`)? Allow `http://localhost` for `DASHBOARD_ORIGIN` only?
F21. **Decided:** split the Prisma schema into files by table group in `prisma/schema/`, with one
     migration history (§4.11).
