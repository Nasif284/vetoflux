# Current task
Spec: docs/specs/monorepo-skeleton.md (approved 2 Dec 2026)
Day 1 (Wed 2 Dec) · Monorepo skeleton, contracts and CI
Branch: chore/monorepo-skeleton
Source: docs/plan/timeline.md, Week 1, Day 1

[HRZ] = touches a human-review zone · [DEP] = adds dependencies (approve before install)

- [x] 1. repo: root toolchain [DEP]
- [x] 2. errors: catalog and generator [DEP: yaml]
- [x] 3. errors: VetofluxError
- [x] 4. config: fail-closed env loader
- [x] 5. logger: pino with fixed redaction [DEP: pino]
- [x] 6. apps: S1, S3, S5 folders and depcruise [HRZ: apps/audit-ledger]
- [x] 7. apps: S4 and dashboard placeholders
- [x] 8. python: uv workspace and policy-engine skeleton [DEP] [HRZ: apps/policy-engine]
- [x] 9. python: insights skeleton
- [x] 10. contracts: buf workspace and first proto [DEP] [HRZ: *.proto]
- [x] 11. infra: local data stack
- [x] 12. ci: pull request workflow
- [x] 13. /review, then /ship-check, then PR (PR #1)

Open questions that must be answered before their step (see spec §12):
- Before step 6: Q1, Q2, Q3, Q6, Q13 (answered 2 Dec, recorded in spec §12 "Answers")

Notes for the next session:
- Read the morning journal in docs/learning/ before starting.
