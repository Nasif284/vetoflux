# Current task
Reference: docs/architecture/conventions.md (adopted 7 Dec 2026; a standing convention, not a
feature spec, so it lives in docs/architecture/ instead of docs/specs/)
Architecture conventions: folder layout, naming, wiring and test placement for every service
Branch: docs/architecture-conventions (from revert/s4-sign-in)

[HRZ] = touches a human-review zone

- [x] 1. docs: conventions.md and service-layouts.md
- [x] 2. rules: architecture, testing, typescript, python [HRZ: .claude/]
- [x] 3. agents and skills: planner, code-reviewer, test-author, new-use-case [HRZ: .claude/]
- [x] 4. layer checks: .dependency-cruiser.cjs [HRZ: lint/layer config]
- [x] 5. skeleton: test/{fakes,integration,e2e} in TS apps, tests/{unit,integration} in Python
      apps, tsconfig include ["src", "test"]
- [x] 6. proof: each new depcruise rule fails on a wrong-way import, then passes
- [x] 7. review (by hand: 2 fixes in f90013a), ship-check gates, PR stacked on #3

Deferred to the first task that needs it (recorded in conventions.md):
- Vitest `unit` / `integration` projects and `test:integration` scripts per app [HRZ: package.json]
- A domain error type in packages/errors (VetofluxError needs a requestId the domain lacks)

Notes for the next session:
- Read the morning journal in docs/learning/ before starting.
- The revert of S4 sign-in (branch revert/s4-sign-in) must merge before this branch.
