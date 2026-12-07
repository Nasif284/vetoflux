---
paths:
  - "**/*.test.ts"
  - "**/test/**"
  - "**/tests/**"
---
# Testing rules

## Where tests go (docs/architecture/conventions.md §7)
- Unit tests: beside the file they test, `<name>.test.ts`. No I/O; ports replaced by fakes.
- Fakes and builders: `apps/<app>/test/fakes/{repositories,services}/` and `test/builders/`
  (S4: `test/fakes/<module>/...`). Production code in `src/` never imports `test/`.
- Integration tests (real Postgres/Redis/Kafka via Testcontainers, `packages/testkit`):
  `test/integration/<name>.int.test.ts`, paths mirroring `src/infrastructure/`.
- End-to-end tests (whole app via `fastify.inject` or the Nest testing module):
  `test/e2e/<name>.e2e.test.ts`.
- Suffix `.test.ts`, never `.spec.ts`.
- Python: `tests/unit/` (mirrors the package path), `tests/integration/`, `tests/fakes/`;
  files `test_*.py`.
- Domain and use cases → unit tests; infrastructure → integration tests; interface → thin tests
  through the framework's test client.

## What tests check
- Each security behaviour gets a named test: `it("blocks when policy engine times out")`.
- Cover the unhappy paths first: timeout, malformed input, missing auth, wrong workspace,
  replayed approval, expired token, oversized payload.
- Cross-tenant test for every endpoint that reads workspace data: workspace A must never see B.
- Never fake the thing under test. What may be faked depends on the kind of test:
  - unit tests: every port the use case needs, with in-memory fakes from `test/fakes/`
    (hand-written classes that implement the port, not mocking-library stubs);
  - integration and e2e tests: real Postgres/Redis/Kafka via Testcontainers; fake only the
    third-party network edge (upstream MCP server, LLM provider, Slack) with `packages/testkit`.
- Don't delete or loosen an existing assertion to make a change pass.
- Coverage gate: 85% lines on S1, S2, S5, `packages/crypto`, `packages/auth`; 70% elsewhere.
