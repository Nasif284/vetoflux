---
name: new-use-case
description: Scaffold one use case in Clean Architecture - port interfaces, use case, in-memory fakes, failing unit test.
argument-hint: "[service] [use-case-name]"
disable-model-invocation: true
---
Scaffold use case `$1` in service `$0`, following `.claude/rules/architecture.md` and the
layout in `docs/architecture/service-layouts.md`.

1. Read the current spec (`docs/tasks/CURRENT.md`) for what this use case must do.
2. Create, in this order:
   - any new domain types it needs (entities / value objects) with their invariants
   - port interfaces in `application/ports/` (only what this use case needs)
   - `application/use-cases/$1` with one `execute` method; no framework imports
   - in-memory fakes for the new ports in `test/fakes/`
   - a unit test for the use case using the fakes, with the spec's test cases (failing)
3. Do NOT write adapters yet. Run the unit test and `pnpm depcruise` (or `uv run lint-imports`)
   and show me the result.
