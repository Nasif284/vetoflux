# Current task
Now: docs/specs/s4-sign-in.md (email-first sign-up, approved 9 Dec 2026; folded into §2–§8 at step 37), step 48, on `feat/s4-sign-in-part2`. Step 33 is skipped (Q2 = A); step 36 is replaced by steps 37–48.
The foundation (part 1) is merged: PR #7.

## testkit-postgres (spec: testkit-postgres)
Done: steps 1–11, PR #6 (`chore/testkit-postgres`).


---
Specs (approved 7 Dec 2026):
- docs/specs/s4-foundation.md (build first)
- docs/specs/s4-sign-in.md (depends on the foundation)

S4 control plane: NestJS/Fastify foundation, then sign-in (email and password, Google, email
verification link, refresh-token rotation, roles)
Branch: feat/s4-sign-in-part2 (from main; the foundation PR #7 is merged)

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
- [x] 12a. `packages/testkit` Postgres helper (F15): spec testkit-postgres, PR #6
- [x] 12. shared: `prisma/schema/main.prisma`, Prisma client and module, `withUser`/`withWorkspace`,
      database-role check [DEP] (F11, F15, F21)
- [x] 13. health: `CheckReadiness` use case, `DependencyProbe` port, fake, unit tests
- [x] 14. health: Prisma probe and `HealthController` (`/healthz`, `/readyz`) (F9, F10)
- [x] 15. app: `AppModule.forRoot` and `createApp()`, test builders (F6, F7, F13, F18)
- [x] 16. app: foundation e2e suite (errors, guards, headers, CORS, log scan, shutdown)
- [x] 17. app: `main.ts`, bootstrap only
- [-] 18. OpenAPI generator with CI drift check: skipped, F12 = later (with sign-in DTOs or the dashboard client)
- [x] 19. /review and /ship-check, then the foundation PR (#7, merged 8 Dec 2026)

## Part 2: sign-in (spec: s4-sign-in)
Prerequisites
- [x] 1. errors: the 5 auth codes
- [x] 2. crypto: random token, sha256, constant-time compare [HRZ] (Q17 approved 8 Dec)
- [x] 3. crypto: Argon2id [HRZ][DEP] (Q10 and Argon2 = `@node-rs/argon2` decided 8 Dec)
- [x] 4. crypto: AES-256-GCM with associated data [HRZ]

Domain
- [x] 5. identity: value objects (8) [HRZ*]
- [x] 6. identity: `User` and `LockoutPolicy` [HRZ*] (Q11)
- [x] 7. identity: `RefreshToken` and `RefreshTokenRotation` [HRZ*] (Q7)
- [x] 8. identity: `ActionToken` and `ExternalLogin` [HRZ*]
- [x] 9. identity: `Role`, `WorkspaceAction`, `RolePermissions` [HRZ*] (Q2)

Use cases (ports, fakes and failing tests first, via /new-use-case)
- [x] 10. IssueSession [HRZ*]
- [x] 11. SignUpWithPassword [HRZ*] (Q12)
- [x] 12. SignInWithPassword [HRZ*]
- [x] 13. RefreshSession [HRZ*]
- [x] 14. SignOut [HRZ*]
- [x] 15. VerifyEmail [HRZ*] (Q13)
- [x] 16. ResendVerificationEmail [HRZ*]
- [x] 16a. errors: `VF_EMAIL_NOT_VERIFIED` (403) (spec §3.10)
- [x] 16b. `email_verified` claim through IssueSession and RefreshSession [HRZ*] (amends 10–13)
- [x] 17. AuthenticateAccessToken [HRZ*] (Q4), returns `emailVerified`
- [x] 17a. shared: `@AllowUnverified()` and the verified check in `AuthenticationGuard` [HRZ]
- [x] 18. AuthorizeWorkspaceAction [HRZ*]
- [x] 19. StartGoogleSignIn [HRZ*] (Q9)
- [x] 19a. errors: `VF_OAUTH_EMAIL_UNVERIFIED` (400) (Q8)
- [x] 20. CompleteGoogleSignIn [HRZ*] (Q8)

Outbound adapters
- [x] 21. prisma: identity migration, models in `prisma/schema/identity.prisma` [HRZ] (Q3)
- [x] 22. Prisma user and lookup repositories [HRZ*]
- [x] 23. Prisma refresh-token repository (row lock, concurrent-refresh test) [HRZ*]
- [x] 24. Prisma action-token and email-outbox repositories [HRZ*] (Q15)
- [x] 25. Prisma external logins and identity transaction [HRZ*]
- [x] 26. crypto adapters [HRZ*]
- [x] 27. jose access tokens [HRZ*][DEP]
- [x] 28. openid-client Google adapter [HRZ*][DEP] (Q18)
- [x] 29. clock and id generator [HRZ*]

Inbound adapters
- [x] 30. auth controller [HRZ*] (Q6, Q14)
- [x] 31. email verification controller [HRZ*]
- [x] 32. Google controller and state cookie [HRZ*]
- [-] 33. `GET /me` [HRZ*]: skipped, Q2 = A (Day 3)

Wiring
- [x] 34. `IdentityModule` and `index.ts`, config fields [HRZ*]
- [x] 35. bind identity use cases to the foundation guards in `app.module.ts`, e2e suite [HRZ]
- [-] 36. replaced by steps 37–48: the /review of 9 Dec 2026 found account squatting (high),
      fixed by the email-first sign-up of spec §13 (approved 9 Dec 2026)

Email-first sign-up (spec §13, approved 9 Dec 2026; E-Q1–E-Q8 decided)
- [x] 37. docs: api.md, db doc, uiux.md (P02, P33, P34, F1); fold §13 into §2–§8, drop §3.10
- [x] 39. identity: domain: the `SignupRequest` entity, additive only [HRZ*] (split 9 Dec:
      takeover removal → 41; verified `registerWithPassword`, `markEmailVerified`,
      `isEmailVerified` → 43; `ActionTokenPurpose` = `password_reset` only → 45)
- [x] 40. shared + identity: remove the verification gate and the `email_verified` claim
      [HRZ: shared/interface/http]
- [x] 41. identity: Google links, never takes over; remove `revokeAllForUser` [HRZ*]
- [x] 42. identity: StartSignUp [HRZ*]
- [x] 43. identity: CompleteSignUp, additive only (9 Dec: the removals moved to 46) [HRZ*]
- [x] 44. prisma: amend the identity migration, additive only (split 9 Dec, your decision):
      `signup_requests` with its policies, grants and count function; the two sign-up templates
      and `signup_email_insert`; step 25's migration folded in (E-Q6) [HRZ: migrations]
- [x] 45. identity: Prisma signup-request repository, outbox methods, transaction modes, additive
      only (9 Dec: `ActionTokenPurpose` = `password_reset` and the outbox's `email_verify`
      template move to 46, like the migration's removals) [HRZ*]
- [x] 46. identity: controllers `signup/start`, `signup/complete`; remove EmailVerificationController,
      `POST /auth/signup`, SignUpWithPassword, VerifyEmail, ResendVerificationEmail; verified
      `registerWithPassword`; remove `markEmailVerified`/`isEmailVerified` and the Google refusal;
      remove `enqueueVerificationEmail`; module wiring of StartSignUp/CompleteSignUp; e2e helpers
      swapped to the new flow (your decision, 9 Dec) [HRZ*]
- [x] 46b. prisma + identity: amend the identity migration again: `users.email_verified_at`
      NOT NULL, drop `email_verify` from the purpose and template CHECKs, integration test 14;
      with them the domain twins: `ActionTokenPurpose` = `password_reset` only (moved from 46 on
      9 Dec) and `User.emailVerifiedAt` typed `Date` (Prisma model non-null) [HRZ: migrations]
- [x] 38. errors: remove `VF_EMAIL_NOT_VERIFIED` and `VF_ALREADY_VERIFIED` (moved after 46 on 9 Dec:
      the guard, resend use case and controller still throw them until then)
- [x] 47. identity: module wiring, config, e2e rewrite [HRZ*] (wiring and the helper swap landed
      in 46; nothing left in config; 47 adds e2e 12 and 13)
- [x] 47a. identity: fixes from the scoped review of b1d2d03..HEAD (9 Dec; your choice: items
      1–5 and 8, and 6 as "restrict EmailAddress") [HRZ: migrations, identity, startup check]
- [x] 47b. docs: spec and db doc match the review fixes (review item 9, 9 Dec)
- [x] 48. /ship-check, one PR (Q21 settled by E-Q5). 9 Dec: ship-check green; the gitleaks
      allowlist (PR #8, exact fixture values only) must merge first; semgrep false positives marked

Notes for the next session:
- Next: step 48. Step 47a (9 Dec), the review fixes:
  1 (high) pool starvation: the three sign-up bags carry `lookups`, a
  `PrismaIdentityLookupRepository` on the transaction's own client; StartSignUp and
  CompleteSignUp lost their pool-level lookup dependency. Regression test: 5 concurrent starts
  on a pool of 2 all succeed (it failed with the old wiring, checked by test-author).
  2 (medium) all five SECURITY DEFINER functions: `search_path = pg_catalog, public, pg_temp`,
  cast `p_email::pg_catalog.text`; `checkDatabaseRole` refuses a login with TEMP on the database
  (infra must REVOKE TEMP from PUBLIC on every service database; the docker init already
  revokes ALL). 3 the purpose tests use `PASSWORD_RESET` / ` password_reset `. 4 `own_signup_request`
  is SELECT only; `own_signup_request_use` (UPDATE) allows only unused → used, so FOR UPDATE
  finds only unused rows; INSERT is a column grant (id, email, token_hash, expires_at,
  requested_ip): the database sets `created_at`, `used_at` starts null; CHECKs
  `ck_signup_requests__expires_at` (> created_at, < created_at + 61 min) and
  `ck_signup_requests__used_at` (> created_at − 1 min). The minute of slack in both: my choice,
  because created_at is database time and expires_at/used_at are application time; the strict
  60-minute bound failed on every real insert. `add` is now a raw INSERT naming the five
  columns (Prisma's createMany named columns outside the grant); the mapper's toCreateData is
  gone. Two integration files now anchor `NOW` at real time instead of a fixed 2026-12-08 date
  (assertions unchanged), because the CHECKs compare database time with the app clock.
  5 comments: VOLATILE snapshot reason, three stale ones, `TODO(… Q20)` at `equals`, describe
  renamed. 8 CompleteSignUp's pre-check also looks up the email: 409 before any Argon2 run.
  6 `EmailAddress` refuses `< > ( ) [ ] , ; : " \`. Not done (your decision pending): 7
  (outbox link tied to the request), canonical-mailbox / per-IP rate limit (Q11), 9 (spec text),
  nits. Local database: recreate it (migration changed again).
- Step 47 (9 Dec): new e2e tests (by
  test-author) "the squat story…" (§8 e2e 12) and "complete after a Google sign-in created the
  account returns 409 VF_CONFLICT and leaves the request unused" (§8 e2e 13); the e2e 9 test
  gained one assertion comparing all headers except `date` and request id. They test code that
  already existed, so they passed at once; to show they can fail I mutated the code and
  restored it: Start sending a sign-up link to an existing account fails only e2e 12, and
  CompleteSignUp's conflict check throwing another code fails only e2e 13. Already covered
  before 47: e2e 9, 11 (happy path), the log scan (step 46's helper swap). Config: nothing left
  (`EMAIL_VERIFY_TTL_SECONDS` dropped at 34, `VERIFY_EMAIL_PATH` at 46). Still open from earlier
  notes: the inaccurate foundation e2e title "with the default deny-all authenticator…", the
  Argon2 timeout flake, the lock-key lower-casing (44), and the real-browser cookie check.
- Step 38 (9 Dec): `VF_EMAIL_NOT_VERIFIED` and `VF_ALREADY_VERIFIED` are gone
  from `catalog.yaml`; catalog test (by test-author) now asserts their absence, and the old
  test of `VF_EMAIL_NOT_VERIFIED` and the 409 entry of `VF_ALREADY_VERIFIED` are removed.
  Nothing else used them. **Correction to step 46b:** its commit did not pass lint; I had said
  lint passed, but turbo stopped at the test failure and lint never ran. Two "always true"
  purpose comparisons (`ActionToken.consume` and the in-memory fake) once only one purpose
  existed. Fixed by `ActionTokenPurpose.equals` (compares as plain strings, with a unit test),
  amended into the 46b commit (not pushed).
- Step 46b (9 Dec): the identity migration (amended in place again) has
  `users.email_verified_at` NOT NULL, purpose CHECK `('password_reset')`, template CHECK
  without `email_verify`; Prisma `User.emailVerifiedAt` is non-null. Domain:
  `ActionTokenPurpose` = `password_reset` only, lifetimes `{ password_reset: 30 }`,
  `User.emailVerifiedAt: Date`, presenter and `SessionResponse.email_verified_at: string`.
  **Your local database needs recreating again** (checksum). Tests by test-author (red before:
  2 unit, 3 integration, 11 type errors). Every raw `INSERT INTO users` seed now sets
  `email_verified_at`; `email_verify` in tests became `password_reset`. Deleted because a second
  purpose can no longer exist: action-token entity tests "an email_verify token lasts 24
  hours", "refuses the wrong purpose", "a wrong purpose does not mark it used…", the
  wrong-purpose branch of the same-message test; in the action-token repository integration
  test the other-purpose seeds of `markOpenTokensUsed` and `countCreatedSince`. Note: the
  purpose check inside `ActionToken.consume` stays but is now untested (only one purpose
  exists); it matters again when a second purpose is added. The presenter's null case is gone
  (not representable). The signup-requests RLS loop still lists 'email_verify' among refused
  templates and passes: RLS WITH CHECK runs before the CHECK constraint. One unit run hit a
  failure in `argon2-password-hasher.test.ts` (the known load flake; message not captured);
  the rerun passed 836/836.
- Step 46 (9 Dec): `AuthController` has `signup/start` (202, no body) and
  `signup/complete` (201 + refresh cookie); `@Public()` is on each of its five routes, not the
  class. DTOs `StartSignUpRequest` (email ≤ 254) and `CompleteSignUpRequest` (token ≤ 43,
  password ≤ 128, display_name ≤ 100). Removed: the three old use cases, the verification
  controller, its three schemas, `enqueueVerificationEmail` (port, adapter, fake, the fake
  store's `emailOutbox`), `markEmailVerified`, `isEmailVerified`, the Google refusal,
  `VERIFY_EMAIL_PATH`. The module wires StartSignUp/CompleteSignUp with module constants
  `SIGNUP_COMPLETE_PATH` = `/signup/complete` and `LOGIN_PATH` = `/login` (so step 47 has
  little wiring left: the new e2e tests 9, 11, 12, 13 and the log scan). Tests by test-author
  (red before the code: 60 unit, 12 e2e). Test changes I made, beyond deleting the files of
  removed code: in the outbox integration test I deleted the three tests of the verification
  email itself (its encryption and row shape are covered by the sign-up email tests, its
  "another user's address" policy by the migration test) and pointed the nonce and key-length
  tests at `enqueueSignupEmail`; in the transaction integration test I deleted "signup-shaped
  work stores user, verify token and outbox row" (the removed flow; `asNewUser` tests cover the
  new one); in start-sign-up's test I removed one assertion on the fake store's
  `emailOutbox`, which no longer exists; in the new controller test I fixed the route-list
  helper, which counted the constructor's `auth` prefix as a route. The test author's own list
  of changed tests is long (every `markEmailVerified` setup and `isEmailVerified` assertion);
  read `git show` for it. Deferred to 46b (my call): `ActionTokenPurpose` narrowing and a
  non-null `emailVerifiedAt`, which belong with the migration change.
- Step 45 (9 Dec): `PrismaSignupRequestRepository` (+ `SignupRequestMapper`;
  `add` uses `createMany` so it needs no read-back under RLS; `save` writes `used_at` only;
  `countCreatedSince` calls `identity_count_signup_requests`), the two outbox methods (one
  private `#enqueue` now serves all three templates, same encryption and associated data
  `${id}|${template}`), and `asSignup` / `asSignupToken` / `asNewUser` in
  `PrismaIdentityTransaction`, with `setSignupTokenHash` in `shared/infrastructure/prisma/
  rls-context.ts` (hex, transaction-local). Kept additive (my call, following your split for 44):
  the `ActionTokenPurpose` and `email_verify` removals moved to 46. Tests by test-author: new
  `prisma-signup-request.repository.int.test.ts` (13) and `sign-up-races.int.test.ts` (3: §8
  12, 13, plus a mixed-case start race); new tests added to the outbox (3) and transaction (10)
  integration files, no existing test changed. The test author ran them only after my code was
  in; I then ran them against the HEAD adapters: 16 failed on the `VF_INTERNAL` stubs and the
  repository file failed on the missing module, so they are red for the right reason.
- Step 44 (9 Dec): the identity migration now creates `signup_requests` (Prisma
  model `SignupRequest`), ENABLE + FORCE RLS, policies `own_signup_request` (one `FOR ALL`
  policy so the doc's single name holds; s4_app has no DELETE grant and inserts are already
  open), `signup_request_insert`, `definer_lookup`; grants SELECT, INSERT, UPDATE (used_at);
  `identity_count_signup_requests(citext, timestamptz)`, VOLATILE because it locks. Its
  advisory-lock key is the LOWER-CASED email (my choice; the spec text says
  `hashtextextended(email, 0)`), so 'A@x' and 'a@x' wait for each other: please confirm.
  Outbox CHECK gains the two sign-up templates (keeps `email_verify` until 46b) and policy
  `signup_email_insert`. Step 25's migration folder is removed (you approved) and its unique
  index is in the identity migration; down.sql updated. Your local database has the old
  migration applied, so Prisma will report a changed checksum: recreate it before the next
  local run. New test `test/integration/migrations/signup-requests-rls.int.test.ts` (27 tests,
  by test-author). After its first red run against the real migration I fixed two bugs in that
  new file, no assertion loosened: the IP read uses `host(requested_ip)` (`inet::text` adds
  `/32`), and the lock test empties the table first (it relied on rows the previous test left).
  For step 45: Prisma `create` uses RETURNING, which needs the new row visible under
  `own_signup_request`, so set `app.signup_token_hash` before inserting.
- Step 43 (9 Dec, your decision: additive only): `CompleteSignUp`,
  `asSignupToken`, `asNewUser`, `SignupRequest.isUsableAt`. The Prisma adapters reject the new
  modes with `VF_INTERNAL` until step 45. `CompleteSignUp` calls `markEmailVerified` after
  `registerWithPassword` until step 46 (TODO). Step 43 also fixed lint in step 42's code (unused
  stub parameters, a void expression in the StartSignUp test); step 42's commit did not pass lint.
- Step 42 (9 Dec): `StartSignUp`, the `SignupRequestRepository` port, the two
  outbox methods and `IdentityTransaction.asSignup`. Until step 45 the Prisma adapters reject
  `asSignup`, `enqueueSignupEmail` and `enqueueExistingAccountEmail` with `VF_INTERNAL` (fail
  closed; no controller calls them yet); TODOs mark them. Test helper
  `test/fakes/shared/services/call-recorder.ts` logs calls for the same-calls test.
- Step 41 (9 Dec): Google links a verified account and REFUSES an unverified
  one with VF_UNAUTHENTICATED until step 46 (your decision: fail closed while password sign-up
  can still create unverified accounts). Step 46 removes that check and its test (TODO in
  `complete-google-sign-in.use-case.ts`). `argon2-password-hasher.test.ts` can time out at
  5 s under load.
- /review of 9 Dec 2026: follow-ups outside §13 (not in steps 37–48 unless you say so): #5
  `REDIRECTED_CODES` vs Q8, #6 row lock on sign-in/verify paths, #7 `ON DELETE SET NULL` on
  `replaced_by_id`, #8 column-level UPDATE grants, #9 DTO `@MaxLength` (covered for signup by
  §13), #10–#18 low and nits; Q11 rate limits.
- Step 35 [HRZ: app.module.ts, app-overrides.ts] needs your review. Decided 9 Dec (spec §3.7):
  two adapters in `identity/interface/http/guards/` (`IdentityRequestAuthenticator` maps the
  use case result to `Principal`; `IdentityWorkspaceAuthorizer` returns `true` only when the use
  case resolves, every rejection propagates to the guard), provided and exported by
  `IdentityModule`. `AppModule` imports `IdentityModule` and binds `REQUEST_AUTHENTICATOR` /
  `WORKSPACE_AUTHORIZER` to them unless a test override is given; deny-all is no longer the
  default (the classes stay, the guard unit tests use them). Test-only seams `memberships` and
  `googleIdentity` in `AppOverrides` → `IdentityModule.withOverrides` (like
  `HealthModule.withProbes`). New `test/e2e/sign-in.e2e.test.ts` (14 tests for §8 e2e 1–13; 8
  is two tests: membership override, and none → 403) with fixture module
  `test/e2e/fixtures/sign-in.fixtures.ts`; the test author added two checks of its own (refresh
  still works after a foreign-Origin refusal; the signup access token stays 403 after verifying).
  Test changed with your approval (9 Dec): foundation e2e "the public routes are exactly …" now
  asserts the exact list of 9 (health + the 7 sign-in routes). Not changed: the foundation e2e
  titled "with the default deny-all authenticator, a valid-looking token returns 401" still
  passes through the real authenticator, but its title is now inaccurate; rename it? Flaky load:
  under `turbo run typecheck lint test`, unit tests sometimes hit the 5 s timeout (one run 10
  files, the next 0; the unit project alone always passes, ~8 s); nothing changed, your call at
  /ship-check (turbo ordering or testTimeout, both review-zone config). Still to check in a real
  browser: the refresh cookie set on Google's cross-site redirect (step 32 note).
- Step 34 [HRZ*]: decided 9 Dec (spec §3.7): `REFRESH_TOKEN_TTL_SECONDS` and
  `EMAIL_VERIFY_TTL_SECONDS` dropped; issuer `vetoflux-control-plane` and audience
  `vetoflux-dashboard` are constants in `identity.module.ts`; the three keys are standard base64
  of exactly 32 bytes, accepted only if they re-encode to the same text (`keyBytes`), all bad
  keys reported in one `ConfigError`; `GOOGLE_REDIRECT_URI` https, or http only on localhost;
  `ACCESS_TOKEN_TTL_SECONDS` 60–3600 (bounds my choice), default 900. `MembershipRepository` →
  `NoMembershipsRepository` (always null). One `JoseAccessTokens` instance is both signer and
  verifier. Verify link path `/verify-email` is a module constant. Module exports
  `AuthenticateAccessToken` and `AuthorizeWorkspaceAction`; `index.ts` exports the module and
  the 11 use cases. **Add to `.env.example` and your `.env`**: `ACCESS_TOKEN_SIGNING_KEY`,
  `OAUTH_STATE_KEY`, `EMAIL_PAYLOAD_KEY` (each `openssl rand -base64 32`, all different),
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`; I can't read env files.
  Test setup fix (typecheck): the module test's `compile()` took `unknown[]` and cast to `[]`;
  now typed `ModuleMetadata["imports"]`, assertions unchanged. The Argon2 adapter test timed
  out once more under load (5015 ms) and passed on the next two runs; still not changed.
  Possible addition (not done, ask): refuse startup if two of the three keys are equal.
- Step 32: Q8 callback errors decided 9 Dec (spec §12, e2e 6 reworded): known refusals 302 to
  `{DASHBOARD_ORIGIN}/login?error=<CODE>`; other errors go to the global filter (JSON 500).
  `GoogleAuthController` (`@Public`, `auth/google/start|callback`, Nest `@Redirect()` with a
  returned `{ url }`) injects both use cases and `GOOGLE_HTTP_OPTIONS` (`{ dashboardOrigin }`,
  Symbol in the controller file, like step 30). State cookie `__Secure-vf_oauth` (my name),
  SameSite=Lax, Path=/api/v1/auth/google, Max-Age 600 from `OAUTH_STATE_LIFETIME_MINUTES`; the
  callback clears it first, on every outcome. Redirected codes: the four decided plus
  `VF_UNAUTHENTICATED` (the use case's "linked user row gone"; please confirm). Missing `code` or
  `state`, or Google's `error=` (user cancelled) → `VF_OAUTH_STATE_INVALID`, use case not called.
  The callback DTO declares Google's extra parameters (`scope`, `authuser`, `prompt`, `hd`,
  `iss`, `error*`) because the pipe refuses undeclared fields; an unknown extra parameter or a
  repeated one is still a JSON 400 from the pipe (the state cookie then just expires). A missing
  `return_to` on start means "/". `CookieReply` options widened to a shared `CookieAttributes`
  (SameSite strict or lax). Check in a real browser at step 35 or later: the refresh cookie
  (SameSite=Strict) is set on the response to Google's cross-site redirect; browsers accept that
  on a top-level navigation, and it is sent on the dashboard's next same-site call.
- Step 31: `EmailVerificationController` at `auth/email`, no class-level `@Public` (each route opts
  out, so a later route is closed by default). `POST verify` is `@Public`, 200
  `{ email_verified_at }`, sets no cookie and returns no token. `POST resend` is
  `@AllowUnverified`, reads `@CurrentPrincipal()` and `request.ip`, 202 with an empty body.
  The controller test uses the real `AuthenticationGuard` with `FakeRequestAuthenticator`.
  No Retry-After on the 429 yet (still open from step 16). Test setup fix (lint
  `unbound-method`): the metadata tests read the handlers through `Reflect.get`; assertions
  unchanged. The Argon2 adapter test once ran past Vitest's 5 s timeout under load (5047 ms);
  it passed alone (858 ms) and on the full rerun. Not changed; tell me if you want a longer
  timeout on it.
  Test-author note: the `bash-guard.sh` hook blocked writing a test file through a heredoc
  ("Blocked: reading secrets"); the Write tool worked. The pattern may be too broad.
- Step 30: Q6 and Q14 decided 8 Dec as recommended (spec §12). `AuthController` (`@Public`,
  `auth/signup|login|refresh|logout`) injects the four use cases by class and `AUTH_HTTP_OPTIONS`
  (`{ dashboardOrigin, clock }`, a Symbol in the controller file, since the module file imports
  the controller; step 34 binds it). Cookie `__Secure-vf_rt` in `cookies/refresh-token.cookie.ts`,
  Max-Age from the domain's `REFRESH_TOKEN_LIFETIME_DAYS` (so `REFRESH_TOKEN_TTL_SECONDS` in the
  spec's config list is unused: drop it at step 34, please confirm). Refresh and logout refuse a
  missing or different `Origin` with 403 `VF_FORBIDDEN` (my choice of code, please confirm) before
  the use case. The cookie is cleared on 401 `VF_UNAUTHENTICATED`/`VF_REFRESH_REUSED` and after a
  successful logout, but kept on a 5xx (the token may still work; the user can retry). DTOs check
  only `IsString`; lengths and formats stay in the value objects. `expires_in` = whole seconds
  from the clock to the access token's `expiresAt`. Amends steps 12–13: `SignInWithPassword` and
  `RefreshSession` results gain `user: User` (the §3.6 body needs email, name and verified time);
  `userId` kept, no existing test changed.
- Step 29: `SystemClock` (`now()` → a new `Date` each call) and `UuidV7IdGenerator` (wraps the
  foundation's `newUuidV7()`) in `infrastructure/system/`, unit tests beside them. Step 34 binds
  them in place of the fakes.
- Step 28 [HRZ: package.json, lockfile] needs your review. Decided 8 Dec: `openid-client` 6.9.1
  pinned (Q16; brings `oauth4webapi` 3.8.9, shares `jose` 6.2.19), tested against a local fake
  issuer (Q18), 5-second timeout per call (Q8), recorded in spec §12.
  `OpenIdClientGoogleIdentity({ issuer, clientId, clientSecret, redirectUri })`: https issuer
  only (plain http only for 127.0.0.1/localhost, for the fake); lazy discovery, cached once it
  succeeds, retried after a failure; `client_secret_post`; ID token alg pinned to RS256 (refuses
  `none`). openid-client skips the ID token signature check for token-endpoint responses by
  default (OIDC Core §3.1.3.7); `enableNonRepudiationChecks` turns it on (checked: without it the
  wrong-key test fails). `state` is not rechecked (`skipStateCheck`; the use case did it).
  Mapping: network error, timeout, 5xx or non-JSON answer → `VF_DEPENDENCY_UNAVAILABLE` (no
  `cause`, so no upstream body or ID token reaches a log); any other openid-client error →
  `rejected`; a missing email → `rejected`; `emailVerified` only on JSON `true`; empty or
  non-string `name` → null. Two `eslint-disable-next-line @typescript-eslint/no-deprecated` with
  reasons: openid-client marks `skipStateCheck` and `allowInsecureRequests` deprecated only to
  flag them. Test setup fix: the fake issuer's `/jwks` route was missing braces, so it never
  answered; assertions unchanged. Step 34 passes `issuer = https://accounts.google.com` and the
  `GOOGLE_*` settings.
- Step 27 [HRZ: package.json, lockfile] needs your review. Q4 decided 8 Dec: HS256, claims as
  recommended, S4 adapter, 15-minute window after sign-out accepted (spec §12). `jose` 6.2.19
  pinned (6.3.1 was too new for `minimumReleaseAge`; its fix touches key resolvers, which we
  don't use). `JoseAccessTokens({ signingKey, issuer, audience, ttlSeconds }, clock, ids)`:
  refuses a key under 32 bytes; header `{ alg: HS256, typ: at+jwt }`; `jti` from `IdGenerator`;
  verify pins the algorithm, `typ`, issuer and audience, requires all eight claims, uses the
  clock as current time, `expired` only when the signature is good (`exp <= now`), any other
  jose error → `invalid`, a non-jose error propagates; `sub` and `sid` must be UUIDs and
  `email_verified` a JSON boolean. Issuer and audience are not in the spec's config list: step 34
  passes constants (please confirm, or add `ACCESS_TOKEN_ISSUER`/`_AUDIENCE` settings).
  `ACCESS_TOKEN_SIGNING_KEY` must be at least 32 bytes, checked at startup. Test setup fix
  (lint): the tampered-payload test rebuilds the token with `parts.join(".")`; assertion unchanged.
- Step 26: five adapters in `infrastructure/crypto/`, unit tests beside them (no I/O).
  `Argon2PasswordHasher` hashes one random password at construction and `verifyDummy` verifies
  against it (same cost as a real verify; made eagerly so the first dummy call is not slower).
  `RandomOpaqueTokenFactory`: 32 random bytes, base64url, `TokenHash` = SHA-256 of the UTF-8
  value. `S256PkceGenerator`: 43-char verifier, `s256Challenge` checked with the RFC 7636 example.
  `ConstantTimeSecretComparer` compares SHA-256 digests, so neither length nor position leaks.
  `AesGcmOAuthStateSealer(key)`: refuses a key that is not 32 bytes; cookie = base64url(nonce ||
  ciphertext+tag), associated data `oauth_state`, JSON with `expiresAt` in epoch ms; `open`
  refuses > 4096 chars or a non-base64url character before decoding, and any wrong shape after.
  Step 34's config needs `OAUTH_STATE_KEY` (32 bytes, checked at startup), separate from
  `EMAIL_PAYLOAD_KEY`.
- Step 25 [HRZ: migrations] needs your review. Decided 8 Dec: one external login per provider
  for each user, enforced by a new migration `20261208010000_identity_one_login_per_provider`
  (unique `(user_id, provider)` replaces `ix_user_external_logins__user_id`; plan doc and spec
  §2.3 updated; the step 21 migration is unchanged). `PrismaExternalLoginRepository(tx)` maps
  both unique indexes to `VF_CONFLICT` (no `cause`: the driver text can hold the Google subject).
  `PrismaIdentityTransaction(prisma, { emailPayloadKey, newId })` wraps the foundation's
  `withUser` and builds the five repositories on that transaction. Spec §8 integration 9 (two
  concurrent resends → one success, one `VF_RATE_LIMITED`) runs the real use case over it, with
  the clock, id and token fakes (their real adapters come at steps 26 and 29). A wrong-length
  payload key fails every transaction (outbox repository constructor); step 34's config schema
  must check the length at startup.
- Step 24: Q15 decided 8 Dec (local key; spec §12). `PrismaActionTokenRepository(tx)`: lock on the
  hash then read; `save` writes `used_at` only (0 rows → plain Error); `markOpenTokensUsed`
  touches unused rows only; `countCreatedSince` counts `created_at >= since`, used or not.
  `PrismaEmailOutboxRepository(tx, { payloadKey, newId })`: refuses a key that is not 32 bytes
  at construction; `payload_enc` = nonce || ciphertext+tag of JSON `{"verify_url"}`, associated
  data `<id>|email_verify`; inserts with `createMany` (no RETURNING, s4_app has no SELECT).
  Step 34 passes `EMAIL_PAYLOAD_KEY` (32 bytes) and `newUuidV7`. New workspace dependency
  `@vetoflux/crypto` in control-plane's package.json and the lockfile [HRZ: package.json].
- Step 23: `PrismaRefreshTokenRepository(tx)`. `findByHashForUpdate` locks with
  `SELECT id … FOR UPDATE` on the hash, then reads through Prisma. `save` writes only
  `replacedById` and `revokedAt`; 0 rows → plain Error (500: the token was loaded in the same
  transaction, so it is a bug). `revokeFamily` / `revokeAllForUser` touch only unrevoked rows
  (first revoke time kept). The spec §8 concurrent-refresh test runs at repository level (two
  transactions doing `RefreshSession`'s steps: one rotate, one reuse, whole family revoked); the
  full use-case race comes with the step 35 e2e suite. The mapper copies the hash into a new
  `Uint8Array` because Prisma's `Bytes` type wants a plain `ArrayBuffer`.
- Step 22: `PrismaUserRepository(tx)` works inside one RLS transaction; `PrismaIdentityLookupRepository(prisma)`
  calls the four SECURITY DEFINER functions with `$queryRaw` (no context). `findByIdForUpdate`
  locks with `SELECT id … FOR UPDATE`, then reads through Prisma. `save` is `updateMany` on
  `(id, version)` with `version: { increment: 1 }`; 0 rows (stale, or hidden by RLS) →
  `VF_VERSION_CONFLICT`. `add` maps only the `uq_users__email` violation to `VF_CONFLICT`, with
  no `cause` (the driver's text can hold the email). Under RLS Postgres omits the key detail, so
  the pg adapter gives no column list; `prisma-unique-violation.ts` reads the index name from
  Postgres's message (if the wording ever changes: generic 500, never a false 409). Steps 23–25
  can reuse it. `UserMapper.toDomain` turns a stored row that breaks a domain rule into a plain
  Error (500), not a 400 `VF_VALIDATION_FAILED`. `has_mfa`/`totp_secret_enc` keep their defaults.
- Step 21 [HRZ: migrations] needs your review. Q3 and Q2 (= A) decided 8 Dec, spec §2.3 and §12.
  Lookups: `identity_user_id_by_email(citext)`, `..._by_refresh_token_hash(bytea)`,
  `..._by_action_token_hash(bytea)`, `..._by_external_login(text, text)`, each `RETURNS uuid`
  (null when none), no state or purpose filter. A read-only `definer_lookup` policy for
  `s4_migrator` lets them see rows under FORCE RLS. `email_outbox`: INSERT only, and only when
  `workspace_id IS NULL` and `to_email` is the context user's own email (so the step 24 adapter
  must insert after the user row exists, and must not use INSERT ... RETURNING: s4_app has no
  SELECT; use `createMany` or `$executeRaw`). Added `ck_email_outbox__status` (queued, sent,
  failed; from the plan doc). Prisma's generated `CREATE SCHEMA IF NOT EXISTS "public"` is left
  out (the migrator has no CREATE on the database). `down.sql` is run by hand.
- citext (testkit Q4) decided 8 Dec: created by the superuser in
  `docker/postgres/init/01-databases.sql`. **Recreate your local Postgres data volume** for it to
  run. Terraform must do the same later.
- The plan doc says the worker "clears `payload_enc`", but the column is NOT NULL: settle at the
  Day 3 worker (empty bytes, or drop NOT NULL).
- Step 20: order is state cookie (missing, empty, unopenable, `now >= expiresAt`, state compared
  through `SecretComparer`) → `exchangeCode` → match by Google subject → refuse if Google's email
  is unverified → match by email (link a verified user; take over an unverified one) → create.
  Every state or code/ID-token failure gives one `VF_OAUTH_STATE_INVALID` message; Google is
  not called on a bad state. `exchangeCode` returns `verified` or `rejected`; a network failure
  propagates (the step 28 adapter throws `VF_DEPENDENCY_UNAVAILABLE`). A linked user signs in even
  if Google now says unverified (spec §4 order). A linked or email-matched user whose row is gone
  → `VF_UNAUTHENTICATED`. Link and takeover use `findByIdForUpdate`; the linked sign-in uses
  `findById` (version check on save, as in password sign-in). Takeover revokes every refresh
  token of the user (new `RefreshTokenRepository.revokeAllForUser`) before the new session.
  Every path calls `recordSuccessfulLogin`, so the lock clears. New: `IdentityRepositories.
  externalLogins`, `findUserIdByExternalLogin` (lookup port), `DISPLAY_NAME_MAX_LENGTH` exported.
  Not done (spec silent): takeover leaves the old account's open action tokens alone (a verify
  token is harmless once verified; a reset link goes to the email owner).
  The test author's rollback test missed `answerExternalLoginWith(null)`, so it took the linked
  path; I added that one setup line (assertions unchanged). The lookup fake compares providers
  with an `as string` cast (lint: only "google" exists), the external-login fake uses a helper.
- Q8 rest decided 8 Dec: a rejected code or ID token → `VF_OAUTH_STATE_INVALID`; Google's email
  not verified → new `VF_OAUTH_EMAIL_UNVERIFIED` (400, step 19a, api.md updated); Google sign-in
  works on a locked account and clears the lock; a bad `name` falls back to the email local part.
  Still open: callback error format (step 32) and Google timeout (step 28).
- Q9 decided 8 Dec: state cookie sealed with AES-256-GCM, SameSite=Lax, HttpOnly, Secure,
  10 minutes, Path=/api/v1/auth/google, cleared on every callback (spec §12).
- Step 19: `StartGoogleSignIn.execute({ returnTo })` → `{ authorizationUrl, sealedState,
  expiresAt }`. `ReturnPath` is checked first; a refusal makes nothing. `state` and `nonce` come
  from `OpaqueTokenFactory.create().value` (no new random port; please confirm). `OAuthState`
  (in the sealer port) carries `expiresAt`; `open` does not check it, so step 20 must compare it
  with the clock. `GoogleIdentity.authorizationUrl` is async (discovery may run first). Google
  gets only the S256 challenge. `OAUTH_STATE_LIFETIME_MINUTES = 10` is exported for the cookie.
- Step 18: `AuthorizeWorkspaceAction.execute({ userId, workspaceId, action })` resolves when
  allowed, else `VF_FORBIDDEN` with one message for "not a member" and "role not allowed". An
  unknown action is forbidden before any lookup; a repository failure propagates (the guard
  turns it into `VF_FORBIDDEN`). `knownActions()` is a second public method beside `execute`
  (the spec binds the use case to `WORKSPACE_AUTHORIZER`, which needs both; please confirm vs.
  the one-`execute` rule). The step 34 binding maps "resolved" to `authorize() → true`.
  `MembershipRepository.findRole(workspaceId, userId) → Role | null`; workspaceId is a plain
  UUID string (no `WorkspaceId` value object yet). Its Prisma adapter (Q2) must run under the
  workspace RLS context. Archived workspaces are not checked here (the spec does not say).
- Step 17a [HRZ: shared/interface/http] needs your review: `Principal.emailVerified`; the guard
  stores `emailVerified` as exactly `true` or `false` (a missing or malformed value → false) and,
  after authenticating, refuses an unverified principal with 403 `VF_EMAIL_NOT_VERIFIED` unless
  the method or class is `@AllowUnverified()`. A missing user ID is still 401 first. The route
  policy refuses `@Public` + `@AllowUnverified` and `@AllowUnverified` + `@RequireWorkspaceAction`
  (method or class, either way round). `FakeRequestAuthenticator` gives verified principals by
  default; a second argument lists unverified tokens. Deny-all authenticators unchanged.
- Step 17: `AccessTokenVerifier.verify(token)` resolves with `{ outcome: "valid", claims }`,
  `"expired"` or `"invalid"` instead of throwing; a thrown error is an adapter bug and propagates
  (the guard turns it into `VF_UNAUTHENTICATED`). Empty token → `VF_UNAUTHENTICATED`, verifier
  not called. Messages never include the token. The result is `AuthenticatedUser` (`userId` is a
  `UserId`); the step 34 binding maps it to the foundation `Principal`. The use case passes
  `emailVerified` through as typed; the step 27 adapter must accept only a JSON boolean, and the
  17a guard's `=== true` check is the runtime backstop.
- Step 16b: `emailVerified` on `AccessTokenSigner.sign` and `IssueSessionInput`; signup and
  sign-in pass the loaded user's state; refresh loads the user after deciding "rotate" and signs
  its current state; a missing user → `VF_UNAUTHENTICATED`, nothing rotated. Reuse and expiry
  paths unchanged (no user read). Refresh and sign-out tests now seed the user row.
  Step 16a done: `VF_EMAIL_NOT_VERIFIED` (403, not retryable) in the catalog.
- Open from step 16: add a concurrent-resend integration test (two resends at 2 tokens → one
  success, one `VF_RATE_LIMITED`) to spec §8 for step 24? Not added yet; asked 8 Dec.
- Step 16: resend locks the user row (`UserRepository.findByIdForUpdate`, added to spec §3.2) so
  concurrent resends cannot both pass the count. The signup token counts toward 3 per hour
  (window `created_at >= now - 1h`), so 2 resends fit in the first hour (please confirm). Order:
  missing user → `VF_UNAUTHENTICATED`, verified → `VF_ALREADY_VERIFIED`, then the limit; a refusal
  writes nothing. `VF_RATE_LIMITED` has no Retry-After yet (open: add it at the controller?).
- Step 15: verify fails with one `VF_TOKEN_INVALID` message for every reason (unknown, empty,
  used, expired, wrong purpose, token row gone, owner mismatch); a failure writes nothing, so a
  `password_reset` token presented here stays usable. New: `ActionToken.restore` (for the step 24
  mapper), `findByHashForUpdate`/`save` on the action-token port, `findUserIdByActionTokenHash`
  (step 21 function: no state or purpose filter). The fake action-token repo now stores copies.
- 8 Dec: no entry before email verification (spec §3.10): restricted session, deny by default
  with `@AllowUnverified()`, `email_verified` claim, verify never signs in, new P34 page, login
  returns `user` like signup. Q13 decided (resend needs sign-in; already verified → 200).
  api.md and uiux.md updated. New steps 16a, 16b, 17a.
- Step 14: sign-out revokes the family of any presented token, whatever its state; an unknown
  token gives `VF_UNAUTHENTICATED` (please confirm vs. a quiet 204). Recorded in spec §11.
- Step 13: reuse revokes the family, commits, then throws `VF_REFRESH_REUSED`; a signed-out
  family's token also gets `VF_REFRESH_REUSED` (spec §11). The refresh lookup must find tokens in
  any state (step 21 function: no state filter). New: `RefreshToken.restore`; fake lookup hooks
  `answerEmailWith` / `answerRefreshTokenWith` (two step 11–12 tests now use them, same asserts).
- Q11 settled 8 Dec: `VF_ACCOUNT_LOCKED` (423, not retryable) added to the catalog; returned
  whenever locked, before any password check; 5 failures reveal that an account exists (accepted).
- Step 12: refusals are returned from the transaction and thrown after it, so a counted failure
  commits. The 5th wrong password still answers `VF_INVALID_CREDENTIALS`; the lock shows from the
  6th. A password outside 12–128 characters gets `VF_VALIDATION_FAILED` at sign-in, unverified.
  New in the domain: `User.restore` (for the step 22 mapper) and `upgradePasswordHash` (refuses
  a user without a password). The in-memory user repository now hands out and stores copies.
- Q12 decided 8 Dec: signup signs in (access token in the body + refresh cookie), 409 kept.
- Step 11: the new user's security stamp comes from `IdGenerator.newId()` (please confirm; the
  spec does not say). The email check runs before hashing, so a 409 is faster than a signup;
  the 409 already reveals the account, so timing adds nothing. `UserRepository.add` must map
  the unique-email violation to `VF_CONFLICT` (step 22). The verification token is made before
  `IssueSession`, so it is the factory's first token in tests.
- Step 10: `IssueSession` takes the caller's `repositories` (no transaction of its own; spec §3.2
  updated, please confirm). Ports hold only the methods used so far; later steps add to them.
  The in-memory store's rollback undoes inserts only; a fake `save` must store a new entity.
- Step 9: roles table encoded as written; please confirm `start_audit_jobs` = owner, admin,
  viewer (not approver). Q2 still open; it does not change the role model.
- Step 8: `ActionToken.issue` takes its lifetime from the purpose (spec §3.1 updated, no
  `expiresAt` input); `consume` gives one `VF_TOKEN_INVALID` message for every reason.
- Q7 decided: 30-day family cap (`family_expires_at` column, add it in the step 21 migration),
  no grace window (the dashboard must refresh from one tab at a time). Recorded in the spec.
- Q8 decided: link + takeover. Q11 decided: 15-minute lock, separate locked code (new catalog
  code and enumeration trade-off at step 12). Recorded in the spec §12.
- Step 6: a failure during a lock does not extend it; after a lock expires the count restarts;
  `takeOverByVerifiedGoogle` throws `VF_INTERNAL` on a verified user or an unchanged stamp.
- Step 5: value-object lengths count code points; `ReturnPath` refuses any `\`, not only `/\`.
- AES-GCM API: `seal(key, plaintext, ad) → { nonce, ciphertext+tag }`, `open(...) → bytes | null`.
- Argon2 known-answer test uses the phc-winner-argon2 vector, not RFC 9106 (needs associated
  data, which `@node-rs/argon2` lacks); spec test list updated, please confirm.
- New package `packages/crypto` (review zone): steps 2–4 need your review before merge.
- Review findings all fixed (blocker, high, mediums, lows 7–16). Foundation PR: #7.
- Request DTOs: use `@ValidBody(Dto)` / `@ValidQuery(Dto)`; plain `@Body()`/`@Query()` refuses startup.
- Add `TRUSTED_PROXY_CIDRS=none` to `.env.example` and your `.env` (replaces TRUST_PROXY_HOPS).
- Review zone now covers all of `shared/interface/http/` plus app.module/app.factory/app-overrides.
- Add `S4_MIGRATOR_PASSWORD` and `S4_APP_PASSWORD` to `.env.example` and your `.env`; compose now
  requires them (init/02-s4-logins.sh). A fresh data volume is needed for the script to run.
- Step 15 decisions are in the spec: no `disableRequestLogging` (`logger: false` covers it),
  `@fastify/cors` 11.4.3 and `@fastify/cookie` 11.1.5 approved, F18 as recommended.
- Read the morning journal in docs/learning/ before starting.
- New rule: .claude/rules/comments.md (needs review, [HRZ: .claude/]).
