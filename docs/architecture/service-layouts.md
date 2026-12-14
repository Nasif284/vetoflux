# Service layouts

How `docs/architecture/conventions.md` looks in each service. The trees show the planned main
files, not every file; sub-folders are created when their first file arrives.

## S1 Edge Gateway (TS, Fastify) · layer first, hot path
```
apps/edge-gateway/
  src/
    domain/
      entities/          tool-call.entity.ts, llm-request.entity.ts
      value-objects/     verdict.value-object.ts, args-fingerprint.value-object.ts, budget.value-object.ts
      services/          pii-mask.ts
    application/
      use-cases/         check-tool-call.use-case.ts, proxy-llm-request.use-case.ts,
                         hold-call.use-case.ts, resume-with-approval.use-case.ts,
                         check-wrapped-call.use-case.ts
      ports/
        use-cases/       one <name>.use-case.port.ts per use case (interface, input/result)
        repositories/    config.repository.port.ts
        services/        verdict-client.port.ts, approval-client.port.ts, upstream-mcp.port.ts,
                         llm-provider.port.ts, rate-limiter.port.ts, event-publisher.port.ts,
                         clock.port.ts
    interface/
      http/
        routes/          mcp.routes.ts, llm-proxy.routes.ts, wrap-check.routes.ts
        schemas/         mcp.request.ts, wrap-check.request.ts
        error-mapper.ts  error code → HTTP / JSON-RPC (-32002 + approval_id); unknown → BLOCK
    infrastructure/
      redis/             repositories/redis-config.repository.ts, lua-rate-limiter.ts
      grpc/              grpc-verdict-client.ts, grpc-approval-client.ts
      kafka/             kafka-event-publisher.ts, disk-spool.ts
      upstream/          http-upstream-mcp.ts, openai-llm-provider.ts
      system/            system-clock.ts
    main.ts              wires adapters by hand, starts Fastify
  test/  fakes/{repositories,services}/  builders/  integration/  e2e/
```
Hot path: no DI container, allocation-light use cases, and fail closed **in the use case**.

## S2 Policy Engine (Python, grpc.aio) · layer first
```
apps/policy-engine/
  src/policy_engine/
    domain/
      entities/          rule.py, verdict.py
      services/          sql_guard.py (sqlglot), cel_rule.py, pii.py
    application/
      use_cases/         evaluate_call.py, compile_bundle.py
      ports/
        use-cases/       one <name>.use-case.port.ts per use case (interface, input/result)
        repositories/    bundle_repository.py      (typing.Protocol)
        services/        classifier.py
    adapters/
      inbound/grpc/      policy_servicer.py
      outbound/          redis/redis_bundle_repository.py, onnx/onnx_classifier.py
    main.py              builds adapters, worker processes, starts the grpc.aio server
  tests/  unit/  integration/  fakes/
```

## S3 Approvals (TS, Fastify + Slack Bolt) · layer first
```
apps/approvals/
  src/
    domain/
      entities/          approval.entity.ts (states, single use, TTL)
      value-objects/     approver-group.value-object.ts, decision.value-object.ts
    application/
      use-cases/         request-approval.use-case.ts, record-decision.use-case.ts,
                         consume-approval.use-case.ts, expire-approvals.use-case.ts
      ports/
        use-cases/       one <name>.use-case.port.ts per use case (interface, input/result)
        repositories/    approval.repository.port.ts
        services/        approver-directory.port.ts, notifier.port.ts,
                         event-publisher.port.ts, clock.port.ts
    interface/
      grpc/              approvals.grpc.ts
      slack/             actions.handler.ts
      jobs/              expire-approvals.job.ts (pg-boss handler → use case)
    infrastructure/
      prisma/            repositories/prisma-approval.repository.ts, mappers/approval.mapper.ts
      slack/             slack-notifier.ts
      kafka/             kafka-event-publisher.ts
    main.ts
  test/  fakes/{repositories,services}/  builders/  integration/  e2e/
```

## S4 Control Plane (TS, NestJS on Fastify) · module first
One Nest module per bounded context, each with the four layers inside.
```
apps/control-plane/
  src/
    modules/
      identity/  workspaces/  agents/  upstreams/  policies/  api-keys/  budgets/  config-publish/
      <module>/
        domain/          entities/, value-objects/, services/
        application/     use-cases/, ports/use-cases/, ports/repositories/, ports/services/
        interface/http/  controllers/, schemas/ (class-validator), presenters/
        infrastructure/  prisma/repositories/, prisma/mappers/, <tech>/
        <module>.module.ts   binds port tokens → adapters and use case tokens → use cases
        index.ts             exports the module's use case ports; the only file other modules import
    shared/
      infrastructure/    prisma/prisma-client.ts, withWorkspace (RLS) helper
      interface/http/    error-filter.ts (error code → HTTP)
    app.module.ts        the API's root module
    app.factory.ts       createApp: builds the API (adapter, hooks, startup checks)
    app-overrides.ts     what tests may swap in createApp
    main.ts              API entry point
    email-worker/        second process: main.ts, email-worker.module.ts, email-worker.factory.ts
    openapi/             build-time generator: main.ts writes openapi.json, openapi-document.ts
  test/
    fakes/<module>/{repositories,services}/  builders/  integration/  e2e/
```
- Nest decorators appear only in `interface/`, `infrastructure/` and `*.module.ts`. Use cases are
  plain classes.
- Modules call each other only through another module's `index.ts` (its use case ports), never its
  repositories or tables. `shared/` never imports `modules/`.

## S5 Audit Ledger (TS, writer + Fastify read API) · layer first
```
apps/audit-ledger/
  src/
    domain/
      entities/          audit-event.entity.ts, checkpoint.entity.ts
      services/          hash-chain.ts
    application/
      use-cases/         append-events.use-case.ts, create-checkpoint.use-case.ts,
                         verify-chain.use-case.ts, export-range.use-case.ts,
                         query-events.use-case.ts
      ports/
        use-cases/       one <name>.use-case.port.ts per use case (interface, input/result)
        repositories/    event-log.repository.port.ts, checkpoint.repository.port.ts
        services/        signer.port.ts, export-sink.port.ts, dedupe-store.port.ts
    interface/
      kafka/             audit.consumer.ts (writer process)
      http/              routes/read.routes.ts, schemas/
      jobs/              checkpoint.job.ts, verify.job.ts, export.job.ts, partition.job.ts
    infrastructure/
      postgres/          repositories/ (postgres.js hot insert, Prisma reads), mappers/
      kms/               kms-signer.ts
      s3/                object-lock-export-sink.ts
    main-writer.ts, main-api.ts   two composition roots, same use cases
  test/  fakes/{repositories,services}/  builders/  integration/  e2e/
```
Append-only: no repository port has an update or delete method for audit events.

## S6 Insights (Python, FastAPI + ingester + Procrastinate) · layer first
```
apps/insights/
  src/insights/
    domain/              entities/ (metrics.py, alert_rule.py), services/ (anomaly.py)
    application/
      use_cases/         ingest_events.py, evaluate_alerts.py, query_usage.py, run_replay.py
      ports/
        use-cases/       one <name>.use-case.port.ts per use case (interface, input/result)
        repositories/    event_repository.py, alert_rule_repository.py
        services/        notifier.py
    adapters/
      inbound/           http/ (FastAPI routers), kafka/ (ingester), jobs/ (Procrastinate tasks)
      outbound/          clickhouse/, sqlalchemy/, ...
    main_api.py, main_ingester.py, main_worker.py
  tests/  unit/  integration/  fakes/
```

## Dashboard (React + Vite)
Not a backend; the same idea, lighter:
```
apps/dashboard/src/
  features/<feature>/   components/, hooks/ (TanStack Query), api.ts
  shared/               ui/, api-client/ (generated from the S4 OpenAPI), lib/
  app/                  router, providers
```
Components never call `fetch` directly; they use the feature's query hooks over the generated
client.
