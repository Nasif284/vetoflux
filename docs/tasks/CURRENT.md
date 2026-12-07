# Current task
Now: docs/specs/testkit-postgres.md (approved 7 Dec 2026, all §11 recommendations accepted).
Branch: `chore/testkit-postgres` from `main`, own PR, merged first; then rebase `feat/s4-sign-in`
and continue the S4 foundation at step 12 (its task list lives on that branch).

## testkit-postgres (spec: testkit-postgres)
- [x] 1. testkit: package skeleton and the pinned image (+ CODEOWNERS/CLAUDE.md review zone, Q9) [HRZ][DEP]
- [x] 2. testkit: option validation and connection URLs (tests first)
- [x] 3. testkit: random passwords (Q3)
- [x] 4. testkit: `startPostgres` without logins (integration tests first; check Q12, Q14, §7 points)
- [x] 5. testkit: `createLogin` and the `logins` option (integration tests first)
- [x] 6. testkit: `migrate` callback and `commandMigration` (tests first)
- [x] 7. depcruise: testkit rules [HRZ]
- [x] 8. turbo: `test:integration` task, not cached, and root script (Q6) [HRZ]
- [x] 9. ci: integration job (Q6) [HRZ]
- [x] 10. docs: testkit findings recorded in the spec (§11). The S4 part (s4-foundation §9, F16, §4.14, step 12; tick 12a) is done on feat/s4-sign-in, where that spec lives
- [ ] 11. /review and /ship-check, then the testkit PR


Notes for the next session:
- Read the morning journal in docs/learning/ before starting.
