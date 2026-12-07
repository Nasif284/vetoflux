# Current task
Spec: docs/specs/s4-sign-in.md (approved 3 Dec 2026, Part A; answers in spec §15)
Days 1–2 · S4 sign-in, Part A: email and password, verification link, refresh rotation, roles
Branch: feat/s4-sign-in (stacked on chore/monorepo-skeleton until PR #1 merges)
Source: docs/plan/timeline.md, Week 1, Days 1–2

[HRZ] = touches a human-review zone · [DEP] = adds dependencies (approved in spec §15)
Step numbers are the spec's §5 numbers. Part B (Google: steps 10, 15, 21, 23) is a later task.

- [x] 1. control-plane: NestJS toolchain proof [DEP] [HRZ: package.json]
- [x] 2. errors: auth error codes, VF_INTERNAL_ERROR, DomainError
- [x] 3. crypto: package with Argon2id password hashing [HRZ] [DEP: @node-rs/argon2]
- [x] 4. crypto: random tokens, SHA-256, constant-time compare [HRZ] (no HMAC: Part B)
- [x] 5. crypto: AES-256-GCM with associated data and a local key [HRZ]
- [x] 6. identity: value objects (Email, PlainPassword, DisplayName, ReturnPath)
- [x] 7. identity: User entity and lockout
- [x] 8. identity: refresh-token decision and action tokens
- [x] 9. identity: roles matrix (32 cells)
- [x] 11. identity: ports and in-memory fakes
- [x] 12. identity: sign-up and password sign-in use cases
- [x] 13. identity: refresh and sign-out use cases
- [x] 14. identity: verify and resend email use cases
- [x] 16. identity: authenticate and authorize use cases
- [x] 17. testkit: Postgres Testcontainer [DEP]
- [x] 18. db: first S4 migration, identity tables and RLS [HRZ: migrations] [DEP: prisma]
- [x] 19. identity: Prisma unit of work and stores, RLS integration tests
- [x] 20. identity: crypto, JWT (jose) and system adapters [DEP: jose, uuid]
- [x] 22. identity: auth HTTP controller [DEP: class-validator, class-transformer, @fastify/cookie]
- [x] 24. auth: deny-by-default guards [HRZ: apps/control-plane/src/auth] + the `POST /auth/email/resend` route (moved from step 22)
- [x] 25. control-plane: wiring and end-to-end test [DEP: @fastify/cors]
- [ ] 26. /review, then /ship-check, then PR

Decisions still needed (spec §15):
- Answers marked † in §15 were filled in by Claude; confirm each before the step that uses it.
- Q12 †: the sign-up email counts toward 3 per hour, confirmed by the developer on 4 Dec 2026 (step 14).
- Q6 †: confirmed by the developer on 4 Dec 2026 (step 16).
- Q13 †: changed by the developer on 4 Dec 2026 (step 16): a non-member gets 403 `VF_FORBIDDEN`, not 404.
- Q14 † and Q15 †: confirmed by the developer on 4 Dec 2026 (step 18), with additions in spec §15.
- Prisma pinned to 7.9.1, not 7.10.x: pnpm's trustPolicy refused 7.10.x because it was
  published without provenance (spec §15, "Dependencies approved").

Notes for the next session:
- Run `pnpm turbo run generate` after cloning: the Prisma client in src/generated/ is gitignored.
- To run S4 locally, copy the new S4 lines from `.env.example` (S4_DATABASE_URL with the
  S4_APP_PASSWORD, DASHBOARD_ORIGIN, API_PUBLIC_URL, EMAIL_PAYLOAD_KEY, JWT_SIGNING_KEY), run
  the migrations as s4_migrator, then start `src/main.ts`. There is no `start` script yet.
- Day 3: replace `NoMembershipReader` in `identity.module.ts` with the Prisma reader.
- Step 26 review notes: `main.ts` has no test (the e2e test covers `createApp` below it). Nest
  exits the process on a dependency-injection error at start-up (no `abortOnError: false`: its
  options type is a class the lint rule refuses as an object literal).
- Local DB: set S4_MIGRATOR_PASSWORD and S4_APP_PASSWORD in .env, then `docker compose down -v`
  once so 02-s4-logins.sh runs. `.env.example` still lacks POSTGRES_USER, POSTGRES_PASSWORD,
  REDIS_PASSWORD, CLICKHOUSE_USER and CLICKHOUSE_PASSWORD, which Compose needs (gap from before).
- Read the morning journal in docs/learning/ before starting.
- Your own change, if you want it: add `apps/control-plane/src/modules/identity/` to the review
  zones in CLAUDE.md and `.github/CODEOWNERS` (Q1).
