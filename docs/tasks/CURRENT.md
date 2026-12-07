# Current task
Now: docs/specs/testkit-postgres.md (approved 7 Dec 2026, all §11 recommendations accepted).
Branch: `chore/testkit-postgres` from `main`, own PR, merged first; then rebase `feat/s4-sign-in`
and continue the S4 foundation at step 12 (its task list lives on that branch).

## testkit-postgres (spec: testkit-postgres)
- [x] 1. testkit: package skeleton and the pinned image (+ CODEOWNERS/CLAUDE.md review zone, Q9) [HRZ][DEP]
- [ ] 2. testkit: option validation and connection URLs (tests first)
- [ ] 3. testkit: random passwords (Q3)
- [ ] 4. testkit: `startPostgres` without logins (integration tests first; check Q12, Q14, §7 points)
- [ ] 5. testkit: `createLogin` and the `logins` option (integration tests first)
- [ ] 6. testkit: `migrate` callback and `commandMigration` (tests first)
- [ ] 7. depcruise: testkit rules [HRZ]
- [ ] 8. turbo: `test:integration` task, not cached, and root script (Q6) [HRZ]
- [ ] 9. ci: integration job (Q6) [HRZ]
- [ ] 10. docs: point S4 at testkit (s4-foundation §9, F16, §4.14, step 12); tick S4 step 12a
- [ ] 11. /review and /ship-check, then the testkit PR


Notes for the next session:
- Read the morning journal in docs/learning/ before starting.
