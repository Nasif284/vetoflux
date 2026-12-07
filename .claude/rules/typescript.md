---
paths:
  - "**/*.ts"
  - "**/*.tsx"
---
# TypeScript rules
- `strict` on; no `any`, no non-null `!` unless justified in a comment.
- Validate inputs with route JSON Schemas (Fastify) or DTO + class-validator (NestJS).
  Types come from the schema, not the other way round.
- Async errors: let them throw to the framework error handler; never swallow with empty catch.
- Logging: `packages/logger` only (pino with redaction). No `console.log`.
- Prisma, Redis, Kafka, gRPC and AWS clients appear only in `infrastructure/`; map rows to
  domain objects there. Prisma types never cross into `application/` or `domain/`.
- Prisma: wrap workspace queries in the `withWorkspace(tx => ...)` helper that runs
  `set_config('app.workspace_id', ...)` inside the transaction. Raw SQL only via `$queryRaw`
  tagged templates (parameterised), never `$queryRawUnsafe`.
- Tests: Vitest. Placement and suffixes are in `.claude/rules/testing.md`.
- Apps compile with `erasableSyntaxOnly`: no constructor parameter properties, enums or
  namespaces. Declare fields (private `#` fields) and assign them in the constructor.
