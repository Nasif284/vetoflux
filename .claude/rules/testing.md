---
paths:
  - "**/*.test.ts"
  - "**/test/**"
  - "**/tests/**"
---
# Testing rules
- Each security behaviour gets a named test: `it("blocks when policy engine times out")`.
- Cover the unhappy paths first: timeout, malformed input, missing auth, wrong workspace,
  replayed approval, expired token, oversized payload.
- Cross-tenant test for every endpoint that reads workspace data: workspace A must never see B.
- No mocks of the thing under test. Mock only the network edge (upstream MCP server, LLM
  provider, Slack) with `packages/testkit` fakes.
- Don't delete or loosen an existing assertion to make a change pass.
- Coverage gate: 85% lines on S1, S2, S5, `packages/crypto`, `packages/auth`; 70% elsewhere.
