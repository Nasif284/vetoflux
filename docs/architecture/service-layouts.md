# Service layouts (Clean Architecture)

Same four layers everywhere; only the adapters differ. Trees show the main folders, not every file.

## S1 Edge Gateway (TS, Fastify)
```
apps/edge-gateway/src/
  domain/          call.ts (ToolCall, LlmRequest), verdict.ts, args-fingerprint.ts,
                   budget.ts, pii-mask.ts, errors.ts
  application/
    use-cases/     check-tool-call.ts, proxy-llm-request.ts, hold-call.ts,
                   resume-with-approval.ts, check-wrapped-call.ts
    ports/         config-store.ts, verdict-client.ts, approval-client.ts, upstream-mcp.ts,
                   llm-provider.ts, rate-limiter.ts, event-publisher.ts, clock.ts
  interface/
    http/          mcp.route.ts, llm-proxy.route.ts, wrap-check.route.ts, schemas/
  infrastructure/
    redis/         redis-config-store.ts, lua-rate-limiter.ts
    grpc/          grpc-verdict-client.ts, grpc-approval-client.ts
    kafka/         kafka-event-publisher.ts, disk-spool.ts
    upstream/      http-upstream-mcp.ts, openai-provider.ts
  main.ts          wires adapters by hand, starts Fastify
```

## S2 Policy Engine (Python, grpc.aio)
```
apps/policy-engine/src/policy_engine/
  domain/          rule.py, verdict.py, sql_guard.py (sqlglot), cel_rule.py, pii.py
  application/
    use_cases/     evaluate_call.py, compile_bundle.py
    ports/         bundle_source.py, classifier.py (Protocol classes)
  adapters/
    inbound/grpc/  policy_servicer.py
    outbound/      redis_bundle_source.py, onnx_classifier.py
  main.py          builds adapters, worker processes, starts grpc.aio server
```

## S3 Approvals (TS, Fastify + Slack Bolt)
```
apps/approvals/src/
  domain/          approval.ts (states, single-use, TTL), approver-group.ts, decision.ts
  application/
    use-cases/     request-approval.ts, record-decision.ts, consume-approval.ts,
                   expire-approvals.ts
    ports/         approval-store.ts, approver-directory.ts, notifier.ts,
                   event-publisher.ts, clock.ts
  interface/
    grpc/          approvals.service.ts
    slack/         actions.handler.ts
    jobs/          expire-approvals.job.ts (pg-boss handler → use case)
  infrastructure/  prisma/, slack/slack-notifier.ts, kafka/
  main.ts
```

## S4 Control Plane (TS, NestJS on Fastify)
One Nest module per bounded context; each module has the four layers inside.
```
apps/control-plane/src/modules/
  identity/        (sign-up, sign-in, TOTP, sessions, Google)
  workspaces/  agents/  upstreams/  policies/  api-keys/  budgets/  config-publish/
    <module>/
      domain/
      application/use-cases/, ports/
      interface/http/   *.controller.ts, dto/ (class-validator), *.presenter.ts
      infrastructure/   prisma-*.repository.ts, *.adapter.ts
      <module>.module.ts  binds port tokens → adapters (the module's composition root)
```
- Nest decorators appear only in `interface/`, `infrastructure/` and `*.module.ts`.
  Use cases are plain classes; Nest injects them through `provide: TOKEN, useFactory`.
- Modules call each other only through another module's exported use cases, never its
  repositories or tables.

## S5 Audit Ledger (TS, writer + Fastify read API)
```
apps/audit-ledger/src/
  domain/          audit-event.ts, hash-chain.ts, checkpoint.ts
  application/
    use-cases/     append-events.ts, create-checkpoint.ts, verify-chain.ts, export-range.ts,
                   query-events.ts
    ports/         event-log.ts, checkpoint-store.ts, signer.ts, export-sink.ts, dedupe-store.ts
  interface/
    kafka/         audit-consumer.ts (writer process)
    http/          read.routes.ts
    jobs/          checkpoint.job.ts, verify.job.ts, export.job.ts, partition.job.ts
  infrastructure/  postgres/ (postgres.js hot insert, Prisma reads), kms/kms-signer.ts,
                   s3/object-lock-sink.ts
  main-writer.ts, main-api.ts   two composition roots, same use cases
```

## S6 Insights (Python, FastAPI + ingester + Procrastinate)
```
apps/insights/src/insights/
  domain/          metrics.py, alert_rule.py, anomaly.py
  application/
    use_cases/     ingest_events.py, evaluate_alerts.py, query_usage.py, run_replay.py
    ports/         event_store.py, alert_store.py, notifier.py
  adapters/
    inbound/       http/ (FastAPI routers), kafka/ (ingester), jobs/ (Procrastinate tasks)
    outbound/      clickhouse_event_store.py, sqlalchemy_alert_store.py, ...
  main_api.py, main_ingester.py, main_worker.py
```

## Dashboard (React + Vite)
Not a backend, but the same idea, lighter:
```
apps/dashboard/src/
  features/<feature>/   components/, hooks/ (TanStack Query), api.ts
  shared/               ui/, api-client/ (generated from S4 OpenAPI), lib/
  app/                  router, providers
```
Components never call `fetch` directly; they use the feature's query hooks over the
generated client.
