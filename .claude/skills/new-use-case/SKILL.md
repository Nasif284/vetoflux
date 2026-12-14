---
name: new-use-case
description: Scaffold one use case in Clean Architecture - port interfaces, use case, in-memory fakes, failing unit test.
argument-hint: "[service] [use-case-name]"
disable-model-invocation: true
---
Scaffold use case `$1` in service `$0`, following `.claude/rules/architecture.md` and the
layout in `docs/architecture/service-layouts.md`.

1. Read the current spec (`docs/tasks/CURRENT.md`) for what this use case must do, and
   `docs/architecture/conventions.md` §2–§5 and §7.
2. Find the base folder: `apps/control-plane/src/modules/<module>/` in S4 (ask which module if
   the spec does not say), otherwise the service's `src/` (Python: `src/<package>/`).
3. Create, in this order (sub-folders only when needed):
   - new domain types with their invariants: `domain/entities/<name>.entity.ts`,
     `domain/value-objects/<name>.value-object.ts`, `domain/services/<name>.ts`
   - ports, only what this use case needs:
     `application/ports/repositories/<name>.repository.port.ts` (save/load data) and
     `application/ports/services/<job>.port.ts` (any other outside tool)
   - `application/ports/use-cases/$1.use-case.port.ts`: the input and result types, an interface
     named for the use case with only `execute(input)`, and its `Symbol` token (S4)
   - `application/use-cases/$1.use-case.ts`: a plain class `<Name>UseCase implements <Name>`,
     dependencies through `constructor(deps: {...})` into `#` fields, one `execute(input)`, no
     framework or DI imports, no config reads
   - in-memory fakes for the new ports in the app's `test/fakes/repositories/` and
     `test/fakes/services/` (S4: `test/fakes/<module>/...`)
   - `application/use-cases/$1.use-case.test.ts` beside the use case, using the fakes, with the
     spec's test cases, unhappy paths first (failing)
   Python: same folders with snake_case names and no suffixes; ports are `typing.Protocol`;
   tests in `tests/unit/` mirroring the path; add `__init__.py` to new package folders.
4. Do NOT write adapters or wiring yet. Run the unit test and `pnpm depcruise`
   (or `uv run lint-imports`) and show me the result.
