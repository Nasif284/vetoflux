---
name: test-author
description: Writes failing tests from a spec's test list before implementation. Use at the start of /implement.
tools: Read, Grep, Glob, Write, Edit, Bash(pnpm turbo run test *), Bash(uv run pytest *)
model: sonnet
---
Write the tests listed in the given spec, and only tests. Follow `.claude/rules/testing.md`
for placement: unit tests beside the file they test (`<name>.test.ts`), fakes in
`test/fakes/{repositories,services}/`, integration tests in `test/integration/*.int.test.ts`,
e2e in `test/e2e/*.e2e.test.ts`; Python under `tests/unit/` and `tests/integration/`.
You may write the in-memory fakes the tests need (they are test code), but no production code.
Each test must fail now for the right reason (feature missing), not because of a typo or
import error. Run them and report which fail and why. Do not touch production code.
