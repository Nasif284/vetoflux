# Current task
Now: docs/specs/testkit-postgres.md (approved 7 Dec 2026, all §11 recommendations accepted).
Branch: `chore/testkit-postgres` from `main`, own PR, merged first; then rebase `feat/s4-sign-in`
and continue the S4 foundation at step 12.

## testkit-postgres (spec: testkit-postgres)
- [ ] 1. testkit: package skeleton and the pinned image (+ CODEOWNERS/CLAUDE.md review zone, Q9) [HRZ][DEP]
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

---
Specs (approved 7 Dec 2026):
- docs/specs/s4-foundation.md (build first)
- docs/specs/s4-sign-in.md (depends on the foundation)

S4 control plane: NestJS/Fastify foundation, then sign-in (email and password, Google, email
verification link, refresh-token rotation, roles)
Branch: feat/s4-sign-in (from main; foundation is the first PR)

[HRZ] = touches a human-review zone · [HRZ*] = identity or guard code, treated as a review zone
until sign-in Q1 is answered · [DEP] = needs dependency approval first (F16 / Q16)

Open questions are still unanswered: foundation §11 F1–F20, sign-in §12 Q1–Q21. Answer the ones
a step depends on before starting that step.

## Part 1: foundation (spec: s4-foundation)
- [x] 0. spike on a throwaway branch, not merged: tsc build, explicit `@Inject`, Vitest on a
      decorated controller, Node running `dist/` (answers F1)
- [x] 1. control-plane: toolchain: tsconfig, tsconfig.build, vitest projects, scripts [HRZ][DEP]
      (only Nest core/common/platform-fastify/testing, rxjs, reflect-metadata approved so far;
      Fastify plugins, class-validator and the `test:integration` script arrive with their steps)
- [x] 2. errors: `VF_INTERNAL` and `VF_PAYLOAD_TOO_LARGE` codes (F3)
- [x] 3. errors: optional `details` on `VetofluxError` (F2)
- [x] 4. errors: `DomainError` (F4)
- [x] 5. shared: config schema and `ConfigModule`
- [x] 6. shared: `LoggerModule` and `PinoNestLogger` (F17)
- [x] 7. shared: error mapper and global filter (tests first)
- [x] 8. shared: validation pipe (tests first; submitted values never echoed)
- [x] 9. shared: `@Public` and deny-by-default `AuthenticationGuard` [HRZ*] (F14)
- [x] 10. shared: `@RequireWorkspaceAction`, `WorkspaceAccessGuard`, startup route-policy check [HRZ*]
- [x] 11. shared: `newUuidV7()`, request ID, request logging and security header hooks (F5, F8, F19)
- [ ] 12a. BLOCKED until approved: spec for a `packages/testkit` Postgres helper (F15), then build it
      (skipped for now on 7 Dec 2026; 13 goes ahead, 14 needs 12 for the Prisma probe)
- [ ] 12. shared: `prisma/schema/main.prisma`, Prisma client and module, `withUser`/`withWorkspace`,
      database-role check [DEP] (F11, F15, F21)
- [x] 13. health: `CheckReadiness` use case, `DependencyProbe` port, fake, unit tests
- [ ] 14. health: Prisma probe and `HealthController` (`/healthz`, `/readyz`) (F9, F10)
- [ ] 15. app: `AppModule.forRoot` and `createApp()`, test builders (F6, F7, F13, F18)
- [ ] 16. app: foundation e2e suite (errors, guards, headers, CORS, log scan, shutdown)
- [ ] 17. app: `main.ts`, bootstrap only
- [ ] 18. OpenAPI generator with CI drift check, only if F12 says now [DEP][HRZ]
- [ ] 19. /review and /ship-check, then the foundation PR

## Part 2: sign-in (spec: s4-sign-in)
Prerequisites
- [ ] 1. errors: the 5 auth codes
- [ ] 2. crypto: random token, sha256, constant-time compare [HRZ] (Q17)
- [ ] 3. crypto: Argon2id [HRZ][DEP] (Q10)
- [ ] 4. crypto: AES-256-GCM with associated data [HRZ]

Domain
- [ ] 5. identity: value objects (8) [HRZ*]
- [ ] 6. identity: `User` and `LockoutPolicy` [HRZ*] (Q11)
- [ ] 7. identity: `RefreshToken` and `RefreshTokenRotation` [HRZ*] (Q7)
- [ ] 8. identity: `ActionToken` and `ExternalLogin` [HRZ*]
- [ ] 9. identity: `Role`, `WorkspaceAction`, `RolePermissions` [HRZ*] (Q2)

Use cases (ports, fakes and failing tests first, via /new-use-case)
- [ ] 10. IssueSession [HRZ*]
- [ ] 11. SignUpWithPassword [HRZ*] (Q12)
- [ ] 12. SignInWithPassword [HRZ*]
- [ ] 13. RefreshSession [HRZ*]
- [ ] 14. SignOut [HRZ*]
- [ ] 15. VerifyEmail [HRZ*] (Q13)
- [ ] 16. ResendVerificationEmail [HRZ*]
- [ ] 17. AuthenticateAccessToken [HRZ*] (Q4)
- [ ] 18. AuthorizeWorkspaceAction [HRZ*]
- [ ] 19. StartGoogleSignIn [HRZ*] (Q9)
- [ ] 20. CompleteGoogleSignIn [HRZ*] (Q8)

Outbound adapters
- [ ] 21. prisma: identity migration, models in `prisma/schema/identity.prisma` [HRZ] (Q3)
- [ ] 22. Prisma user and lookup repositories [HRZ*]
- [ ] 23. Prisma refresh-token repository (row lock, concurrent-refresh test) [HRZ*]
- [ ] 24. Prisma action-token and email-outbox repositories [HRZ*] (Q15)
- [ ] 25. Prisma external logins and identity transaction [HRZ*]
- [ ] 26. crypto adapters [HRZ*]
- [ ] 27. jose access tokens [HRZ*][DEP]
- [ ] 28. openid-client Google adapter [HRZ*][DEP] (Q18)
- [ ] 29. clock and id generator [HRZ*]

Inbound adapters
- [ ] 30. auth controller [HRZ*] (Q6, Q14)
- [ ] 31. email verification controller [HRZ*]
- [ ] 32. Google controller and state cookie [HRZ*]
- [ ] 33. `GET /me` [HRZ*] (only if Q2 = B)

Wiring
- [ ] 34. `IdentityModule` and `index.ts`, config fields [HRZ*]
- [ ] 35. bind identity use cases to the foundation guards in `app.module.ts`, e2e suite [HRZ]
- [ ] 36. /review and /ship-check, PR (Q21: one or two PRs)

Notes for the next session:
- Next: you run `/plan-feature testkit-postgres`; after approval, steps 12a → 12 → 14 → 15 in order.
- Step 15 decisions are in the spec: no `disableRequestLogging` (`logger: false` covers it),
  `@fastify/cors` 11.4.3 and `@fastify/cookie` 11.1.5 approved, F18 as recommended.
- Read the morning journal in docs/learning/ before starting.
- New rule: .claude/rules/comments.md (needs review, [HRZ: .claude/]).
