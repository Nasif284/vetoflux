# Spec · s4-openapi

Status: **APPROVED** by the owner, 10 Dec 2026 (with `@nestjs/swagger`) · Written by Claude, 10 Dec 2026 · Built by: Claude
Branch: `feat/s4-openapi` (from `main`) · Blocks: `dashboard-foundation-auth` Gate A

## 1. Goal

Generate an OpenAPI 3.1 document for every S4 HTTP route from the NestJS controllers and
request/response schema classes, commit it as `apps/control-plane/openapi.json`, and fail CI
when it is out of date. The dashboard generates its API types from that file
(`openapi-typescript`), so CLAUDE.md's "contracts are generated" holds for the browser too.

**Out of scope:** serving the document or a Swagger UI from the running API (not exposed in any
environment), client SDKs, and any change to route behaviour.

## 2. Design

- Add `@nestjs/swagger` (dependency of `apps/control-plane`). It reads route metadata from the
  Nest app; it does not change request handling.
- S4 compiles without `emitDecoratorMetadata`, so field types are not inferred: every field of
  every `*.request.ts` / `*.response.ts` class gets an explicit `@ApiProperty` /
  `@ApiPropertyOptional` with its type, format, enum, length limits and nullability, matching the
  class-validator rules already on it. No validation rule changes.
- Each controller method declares its success status and body, and its error responses with the
  shared `ErrorResponse` schema (the `@vetoflux/errors` wire shape) and the codes it can return,
  taken from the existing controller and e2e tests.
- Bearer auth is a security scheme; `@Public()` routes declare none. The refresh cookie is
  documented as a cookie security scheme on `/auth/refresh` and `/auth/logout`.
- `src/main-openapi.ts` (a `main-*` entry point, compiled with the app: Node cannot run the
  decorated sources directly) builds the app through `createApp` with a fixed, fake config that
  is never read from the environment (`createApp` opens no database connection, so a placeholder
  URL is enough), calls `SwaggerModule.createDocument`, sorts keys, and writes `openapi.json`.
  Script: `pnpm --filter @vetoflux/control-plane generate:openapi`. Prettier ignores the file;
  test 1 compares it byte for byte.
- CI: after `generate`, run `generate:openapi` and `git diff --exit-code apps/control-plane/openapi.json`.
  [HRZ: `.github/`]

## 3. Security notes

- The document is generated at build time only; the running API has no `/docs` or
  `/openapi.json` route (test 3).
- The fake config used by the generator holds no real secret and is not read from the
  environment.
- The document lists route shapes, not data; it is safe to commit.

## 4. Tests

1. `openapi.json` is up to date with the controllers (the generator output equals the committed
   file).
2. every route the app registers appears in the document with its method and path, and every
   documented path is a real route.
3. the running app serves no OpenAPI document or Swagger UI (`GET /docs`, `/api/v1/openapi.json`
   → 404).
4. for each response schema, a real response from the e2e suite validates against the document
   (sign-in session, `/me`, workspace, member, invite pages, error body).

## 5. Steps

1. Add `@nestjs/swagger` [DEP][HRZ: package.json, lockfile]; tests 2 and 3 failing.
2. `@ApiProperty` on identity schemas and controllers.
3. The same for workspaces and health.
4. Generator script, `openapi.json`, test 1, test 4.
5. CI check [HRZ: .github/]; /review, /ship-check, PR.

## 6. Dependency (needs approval)

| Package | Why | Maintenance |
|---|---|---|
| `@nestjs/swagger` 12.1.x | official NestJS OpenAPI module; peer range `@nestjs/core ^12` matches S4 | NestJS core team; 12.1.3 released 26 Nov 2026 |

`reflect-metadata` is already a dependency. `@fastify/static` (an optional peer, only for
Swagger UI) is not added.
