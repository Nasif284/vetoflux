# Spec · s4-sign-in

Status: APPROVED 7 Dec 2026; open questions in §12 still to answer · Branch: `feat/s4-sign-in` (proposed) · Planned: 7 Dec 2026
Source: `docs/plan/timeline.md` Week 1, Days 1–2
**Depends on:** `docs/specs/s4-foundation.md` (app shell, config, logger, error filter, validation
pipe, deny-by-default guards, Prisma client and RLS helpers, test harness). Build that spec first.

> "S4 (TypeScript, NestJS) sign-in: email and password, Google, email verification link,
> refresh-token rotation, roles" (timeline.md, Week 1)

Note: an earlier S4 sign-in attempt was reverted (branch `revert/s4-sign-in`, see CURRENT.md).
This spec starts again from the conventions adopted on 7 Dec 2026 and reuses no code from that
attempt.

**Goal:** a person can sign up and sign in to S4 with email and password or Google, verify their
email through a one-time link, and keep a session with a 15-minute access token and a rotating
refresh cookie that revokes its whole family on reuse. The foundation's global guards are bound to
the identity use cases, so every later endpoint gets authentication and workspace-role checks.

**Out of scope:** everything in `s4-foundation.md`; forgot and reset password; `PATCH /me`;
MFA/TOTP; sending email (the outbox worker and SES are Day 3); workspaces, members and invites
endpoints (Day 3); dashboard pages (Days 6–7). `GET /me` depends on Q2.

---

## 1. Human-review zones (read first)

| Path | Why it is a zone |
|---|---|
| `packages/crypto/` (new) | CLAUDE.md zone. Argon2id, random tokens, SHA-256, constant-time compare, AES-256-GCM |
| `apps/control-plane/src/modules/identity/` | A review zone in CLAUDE.md and CODEOWNERS (Q1, decided 7 Dec 2026) |
| `apps/control-plane/prisma/migrations/` | CLAUDE.md zone (`any migrations/`): tables, RLS policies, SECURITY DEFINER functions, grants |
| `apps/control-plane/src/app.module.ts` binding of the authenticator and authorizer | Decides who is authenticated everywhere; review with the identity module |
| `apps/control-plane/package.json`, `pnpm-workspace.yaml`, lockfile | CODEOWNERS: new dependencies and `allowBuilds` |
| `packages/errors/catalog.yaml` | Not a zone. Listed because it adds public error codes |

Steps that touch one of these are marked **[HRZ]**; **[HRZ*]** means "a zone once Q1 is answered;
treated as one until then".

## 2. Contracts touched

### 2.1 HTTP endpoints (quoted from `docs/plan/api.md`, "S4 Control Plane API · 1")

| Endpoint | Method and path | Success | Error |
|---|---|---|---|
| Sign up | `POST /auth/signup` | 201 account created, verification email sent (password at least 12 characters) | 409 `VF_CONFLICT` email already registered |
| Sign in | `POST /auth/login` | 200 access token + refresh cookie | 401 `VF_INVALID_CREDENTIALS` |
| Start Google sign-in | `GET /auth/google/start?return_to=…` | 302 to Google, state in a signed cookie | 400 `VF_VALIDATION_FAILED` bad return path |
| Google sign-in callback | `GET /auth/google/callback` | 302 to the app, refresh cookie set | 400 `VF_OAUTH_STATE_INVALID` |
| Refresh session | `POST /auth/refresh` | 200 new access token | 401 `VF_REFRESH_REUSED` (whole token family revoked) |
| Sign out | `POST /auth/logout` | 204 | 401 `VF_UNAUTHENTICATED` |
| Verify email | `POST /auth/email/verify` | 200 `email_verified_at` set | 400 `VF_TOKEN_INVALID` |
| Resend verification email | `POST /auth/email/resend` | 202 sent | 409 `VF_ALREADY_VERIFIED` |
| Get current user | `GET /me` | 200 user + workspaces and roles | 401 `VF_TOKEN_EXPIRED` |

Paths are under `/api/v1` (foundation global prefix). "Every row also returns the common errors
from Conventions (401, 403, 400, 429, 500)." Every route except resend and `/me` is `@Public()`
(they run before the user has an access token). Resend and `/me` are `@AllowUnverified()` (§3.10):
the only authenticated routes an unverified user may call.

Other rules quoted from the plan docs:
- api.md: "Person → Control Plane | `Authorization: Bearer <access_token>` from Sign in; refresh
  token in an HTTP-only cookie, rotated on every use | Access token 15 minutes"
- api.md: "Refresh tokens rotate on every use. If an old refresh token is presented again, S4
  treats it as stolen and revokes the whole family, which is why the Refresh error example is
  `VF_REFRESH_REUSED`."
- api.md: "Reset and verification links carry a one-time token; only its hash is stored
  (`user_action_tokens`). Emails are queued in `email_outbox` and sent by a background worker in
  S4 … Unverified users can sign in but cannot create agent keys." **Changed 8 Dec 2026
  (§3.10):** unverified users get a restricted session that reaches only verification; api.md
  is updated to match.
- HLD §3: "Google | Both, S4 | Dashboard sign-in | OAuth 2.0 with PKCE".
- HLD §7: "Email and password or Google sign-in; 15-minute access token, HTTP-only refresh cookie,
  optional TOTP" (TOTP is out of scope).
- uiux.md: "No 'Keep me signed in' option: every session uses the rotating refresh cookie."
  "Email sign-ups get a verify link … until verified, a banner shows and creating a key is blocked."
  **Changed 8 Dec 2026 (§3.10):** no banner; an unverified user sees only the new "Verify your
  email" page P34, and reaches Create workspace after verifying. uiux.md F1 is updated to match.

The request and response bodies are not in `docs/plan/` (they are Postman examples). §3.6 proposes
them; Q14 asks you to confirm.

### 2.2 Roles (quoted from api.md "Roles")

| Action | Owner | Admin | Approver | Viewer |
|---|---|---|---|---|
| Read any page or list | Yes | Yes | Yes | Yes |
| Decide approvals (must also be in the approval's group) | Yes | Yes | Yes | No |
| Agents, keys, grants, upstreams, tool labels and reviews | Yes | Yes | No | No |
| Edit, validate, test, replay, publish and roll back policies | Yes | Yes | No | No |
| Workspace settings, approver groups, Slack, alert rules | Yes | Yes | No | No |
| Invite members, list invites, change roles, remove members | Yes | Yes | No | No |
| Start integrity checks and audit exports | Yes | Yes | No | Yes |
| Archive the workspace | Yes | No | No | No |

"The last owner can never be removed or demoted (`VF_LAST_OWNER`)." That rule belongs to Day 3
(changing roles); it is not built here.

### 2.3 Tables (quoted from `docs/plan/db/s4-control-plane.md`)

Created in this task's migration (Prisma `@@map`/`@map` to the snake_case names below):

- **`users`** (global): `id uuid PK`; `email citext NOT NULL uq_users__email`;
  `email_verified_at timestamptz` "Null until verified"; `display_name text NOT NULL, 1–100 chars`;
  `password_hash text` "Null for Google-only accounts; Argon2id encoded string";
  `security_stamp text NOT NULL` "Changes on password reset; invalidates sessions";
  `has_mfa boolean NOT NULL DEFAULT false`; `totp_secret_enc bytea`;
  `failed_login_count integer NOT NULL DEFAULT 0, ≥ 0` "Lockout after 5"; `locked_until timestamptz`;
  `last_login_at timestamptz`; `created_at`, `updated_at`, `version`.
- **`user_external_logins`** (global): `id`; `user_id NOT NULL FK → users ON DELETE CASCADE`;
  `provider text NOT NULL CHECK in ('google')`; `provider_user_id text NOT NULL`; `created_at`;
  `uq_user_external_logins__provider__provider_user_id` "One Google account maps to one user".
- **`refresh_tokens`** (global): `id`; `user_id NOT NULL FK → users ON DELETE CASCADE`;
  `token_hash bytea NOT NULL unique` "SHA-256 of the token; the token itself is only in the cookie";
  `family_id uuid NOT NULL` "All tokens from one sign-in share it";
  `replaced_by_id uuid FK → refresh_tokens` "Set when rotated"; `expires_at NOT NULL` "14 days";
  `family_expires_at NOT NULL` "30 days after sign-in, the same on every token of the family (Q7)";
  `revoked_at`; `ip inet` "Kept 90 days"; `user_agent text ≤ 500 chars`; `created_at`.
  "Reuse detection: if a token that was already rotated is presented again, every token in its
  `family_id` is revoked."
- **`user_action_tokens`** (global, "append-only except `used_at`"): `id`; `user_id NOT NULL FK →
  users ON DELETE CASCADE`; `purpose text NOT NULL CHECK in ('password_reset', 'email_verify')`;
  `token_hash bytea NOT NULL unique`; `expires_at NOT NULL` "30 minutes for reset, 24 hours for
  verify"; `used_at` "Set once; a used token is refused"; `requested_ip inet`; `created_at NOT NULL`;
  index `(user_id, purpose, created_at)` "Rate limit: 3 per hour per purpose".
  "A new token of the same purpose marks older unused ones as used."
- **`email_outbox`**: `id`; `workspace_id FK → workspaces` "Null for account emails";
  `to_email citext NOT NULL`; `template text NOT NULL CHECK in ('invite', 'password_reset',
  'email_verify')`; `payload_enc bytea NOT NULL` "Envelope-encrypted template data, including the
  one-time link"; `status text NOT NULL default 'queued'`; `attempts`, `last_error`;
  `provider_message_id`; `created_at`, `sent_at`; index `(status, created_at)`.
  "The row is written in the same transaction as the invite or token."
  The FK to `workspaces` cannot exist before the `workspaces` table (Q2). Decided in §11: create
  the column without the FK now; Day 3 adds the FK in its own migration.

Indexes (doc "Indexes"): `users` unique `email`; `user_external_logins` unique
`(provider, provider_user_id)` and, since step 25 (decided 8 Dec 2026, its own migration), unique
`(user_id, provider)` in place of `(user_id)`; `refresh_tokens` unique `token_hash`, `(family_id)`,
`(expires_at)`. Plus an index on every FK column not already covered ("Postgres does not index
foreign-key columns automatically"): `refresh_tokens(user_id)`, `refresh_tokens(replaced_by_id)`.

Row-level security (doc "Row-level security"):

| Policy | Applies to | Condition |
|---|---|---|
| `own_identity` | `users`, `user_external_logins`, `refresh_tokens`, `user_action_tokens` (Q3) | "`user_id` (or `id`) `= current_setting('app.user_id')::uuid`; the sign-in lookup by email runs through a single SECURITY DEFINER function" |
| `own_memberships` | `memberships` (read only) | "`user_id = current_setting('app.user_id')::uuid`" (only if Q2 = B) |

Q3 decided 8 Dec 2026: `user_action_tokens` joins `own_identity`. `email_outbox` gets one
INSERT-only policy for `s4_app` (`account_email_insert`): `workspace_id IS NULL` and `to_email`
equal to the email of the user in `app.user_id`. `s4_app` has no SELECT or UPDATE on it, so it never
reads a queued link back; the Day 3 sending worker gets its own login (`s4_system`) and policy.
Four SECURITY DEFINER lookups, each returning one `uuid` or null, none filtering on state or
purpose: `identity_user_id_by_email(citext)`, `identity_user_id_by_refresh_token_hash(bytea)`,
`identity_user_id_by_action_token_hash(bytea)`,
`identity_user_id_by_external_login(text, text)`. FORCE applies RLS to the owner too, so a
read-only `definer_lookup` policy for `s4_migrator` lets these functions see the rows.

### 2.4 Error codes (`packages/errors/catalog.yaml`)

New codes, all named in api.md (statuses from the endpoint table):

| Code | HTTP | Retryable | Used by |
|---|---|---|---|
| `VF_INVALID_CREDENTIALS` | 401 | false | Sign in |
| `VF_OAUTH_STATE_INVALID` | 400 | false | Google callback: bad, expired or mismatched state, or Google rejects the code or ID token (Q8) |
| `VF_OAUTH_EMAIL_UNVERIFIED` | 400 | false | Google callback: no linked login and Google says the email is not verified (Q8; added to api.md) |
| `VF_REFRESH_REUSED` | 401 | false | Refresh |
| `VF_TOKEN_INVALID` | 400 | false | Verify email |
| `VF_ALREADY_VERIFIED` | 409 | false | Resend |
| `VF_ACCOUNT_LOCKED` | 423 | false | Sign in, while the account is locked (Q11; not in api.md) |
| `VF_EMAIL_NOT_VERIFIED` | 403 | false | Any authenticated route not marked `@AllowUnverified()`, for an unverified user (§3.10; added to api.md) |

The 500 code, `VF_PAYLOAD_TOO_LARGE`, `details` and `DomainError` come from the foundation.
Existing codes used: `VF_VALIDATION_FAILED`, `VF_UNAUTHENTICATED`, `VF_TOKEN_EXPIRED`,
`VF_FORBIDDEN`, `VF_NOT_FOUND`, `VF_CONFLICT`, `VF_VERSION_CONFLICT`, `VF_RATE_LIMITED`,
`VF_DEPENDENCY_UNAVAILABLE`.

### 2.5 Not touched
No proto, no Kafka topic or event (Q19), no Redis keys.

## 3. Design

Module: `apps/control-plane/src/modules/identity/`, following the module template in
`s4-foundation.md` §4.3. Paths are relative to `apps/control-plane/` unless they start with
`packages/`.

### 3.1 Domain (`src/modules/identity/domain/`)

Value objects (`domain/value-objects/`). Each is immutable and validated in a static `create()`
that throws a `DomainError` with a code from `packages/errors`.

| File | Type | Invariant |
|---|---|---|
| `user-id.value-object.ts` | `UserId` | A UUID string (v7 when generated by us) |
| `email-address.value-object.ts` | `EmailAddress` | Trimmed, 3–254 chars, one `@`, no control characters or spaces. Case is kept; equality ignores case (matches `citext`) |
| `display-name.value-object.ts` | `DisplayName` | Trimmed, 1–100 chars (doc), no control characters (it ends up in emails) |
| `plain-password.value-object.ts` | `PlainPassword` | At least 12 characters (api.md), at most the Q10 maximum. `toString()` and `toJSON()` return `"[redacted]"`, so a log or `JSON.stringify` cannot leak it |
| `password-hash.value-object.ts` | `PasswordHash` | Opaque Argon2id encoded string, starts with `$argon2id$` |
| `token-hash.value-object.ts` | `TokenHash` | Exactly 32 bytes (SHA-256) |
| `return-path.value-object.ts` | `ReturnPath` | A path inside the dashboard: starts with one `/`, not `//` or `/\`, no scheme, no control characters, ≤ 2,048 chars. Anything else is `VF_VALIDATION_FAILED` (open-redirect defence) |
| `action-token-purpose.value-object.ts` | `ActionTokenPurpose` | `email_verify` or `password_reset` (only `email_verify` is used now) |
| `role.value-object.ts` | `Role` | `owner`, `admin`, `approver` or `viewer` |
| `workspace-action.value-object.ts` | `WorkspaceAction` | One of the eight rows of §2.2: `read`, `decide_approvals`, `manage_agents`, `manage_policies`, `manage_workspace`, `manage_members`, `start_audit_jobs`, `archive_workspace` |

Entities (`domain/entities/`). Private constructor, static factories, no public setters.

- `user.entity.ts` → `User`
  - `registerWithPassword({ id, email, displayName, passwordHash, securityStamp, now })`: email not
    verified, counters zero.
  - `registerFromGoogle({ id, email, displayName, securityStamp, now })`: `emailVerifiedAt = now`
    (Google said `email_verified`), `passwordHash = null`.
  - `isLocked(now)`; `canUsePassword()` (has a hash); `recordFailedLogin(now, policy)`;
    `recordSuccessfulLogin(now)` (resets the count, clears the lock, sets `lastLoginAt`);
    `markEmailVerified(now)` (keeps the first time if already verified);
    `takeOverByVerifiedGoogle({ newSecurityStamp, now })` (only if Q8 is accepted: marks verified,
    removes `passwordHash`, sets a new security stamp).
  - `version` is carried for optimistic locking on save.
- `refresh-token.entity.ts` → `RefreshToken`: `issue({ id, userId, tokenHash, familyId,
  familyExpiresAt, ip, userAgent, now })` sets `expiresAt` to the earlier of now + 14 days and
  `familyExpiresAt` (Q7); `RefreshToken.familyExpiresAtFor(now)` gives now + 30 days for a new
  family; `markReplacedBy(id)`, `revoke(now)`, getters. `userAgent` is cut to 500 chars.
- `action-token.entity.ts` → `ActionToken`: `issue({ id, userId, purpose, tokenHash, requestedIp,
  now })`; `expiresAt` comes from the purpose (24 hours for `email_verify`, 30 minutes for
  `password_reset`), so no caller can pick a longer lifetime. `consume(purpose, now)` throws `VF_TOKEN_INVALID` when the token is used,
  expired or for another purpose, and sets `usedAt` once.
- `external-login.entity.ts` → `ExternalLogin`: `{ id, userId, provider: "google", providerUserId }`;
  `providerUserId` is 1–255 printable ASCII characters (the OpenID Connect limit for `sub`).

Domain services (`domain/services/`, pure, no I/O):
- `refresh-token-rotation.ts` → `RefreshTokenRotation.decide(token, now)` returns
  `"rotate" | "reused" | "expired"`. `reused` when `replacedById` or `revokedAt` is set; `expired`
  at or after `expiresAt` or `familyExpiresAt`. Reuse is
  checked **before** expiry, so an old stolen token still revokes its family.
- `lockout-policy.ts` → `LockoutPolicy` with `maxFailures = 5` (doc) and `lockMinutes` (Q11).
- `role-permissions.ts` → `RolePermissions.allows(role, action)`: the §2.2 table as a constant
  map. Anything not in the map is denied.

### 3.2 Application (`src/modules/identity/application/`)

Use cases (`application/use-cases/`), one line each. Each has a `.test.ts` beside it.

| File | Class | What it does |
|---|---|---|
| `issue-session.use-case.ts` | `IssueSession` | Starts a new token family: a refresh token and its row, plus a signed access token. Called only by the three sign-in use cases, never by a controller |
| `sign-up-with-password.use-case.ts` | `SignUpWithPassword` | Validates input, hashes the password, inserts the user, an `email_verify` action token and an `email_outbox` row in one transaction; `VF_CONFLICT` on a taken email; then `IssueSession` in the same transaction (Q12) |
| `sign-in-with-password.use-case.ts` | `SignInWithPassword` | Looks up by email, checks the lock, verifies the password (a dummy verify when the user is missing or Google-only), updates counters, rehashes if needed, then `IssueSession` |
| `refresh-session.use-case.ts` | `RefreshSession` | Hashes the cookie token, locks its row, then either rotates (new row, `replaced_by_id` on the old one, new access token whose `emailVerified` is read from the user now, §3.10) or, on reuse, revokes the whole family and fails with `VF_REFRESH_REUSED` |
| `sign-out.use-case.ts` | `SignOut` | Revokes the family of the presented refresh token |
| `verify-email.use-case.ts` | `VerifyEmail` | Consumes an `email_verify` token once and sets `email_verified_at`. An already verified user with a valid unused token gets 200, the token is used and the first time is kept (Q13). Never issues a session (§3.10) |
| `resend-verification-email.use-case.ts` | `ResendVerificationEmail` | `VF_ALREADY_VERIFIED` if verified; `VF_RATE_LIMITED` past 3 per hour; marks older open tokens used; new token + outbox row in one transaction |
| `authenticate-access-token.use-case.ts` | `AuthenticateAccessToken` | Verifies an access token, returns the principal (`userId`, `sessionFamilyId`, `emailVerified`); `VF_TOKEN_EXPIRED` or `VF_UNAUTHENTICATED`. Bound to the foundation's `REQUEST_AUTHENTICATOR` |
| `authorize-workspace-action.use-case.ts` | `AuthorizeWorkspaceAction` | Loads the caller's role in the workspace and checks `RolePermissions`; `VF_FORBIDDEN` when there is no membership or the role does not allow it. Bound to the foundation's `WORKSPACE_AUTHORIZER` (also supplies `knownActions()`) |
| `start-google-sign-in.use-case.ts` | `StartGoogleSignIn` | Validates `return_to`, makes `state`, `nonce` and a PKCE verifier, returns Google's authorization URL and the sealed state for the cookie |
| `complete-google-sign-in.use-case.ts` | `CompleteGoogleSignIn` | Opens the sealed state, compares `state` in constant time, exchanges the code (PKCE, nonce checked), finds, links or creates the user (Q8), then `IssueSession` |
| `get-current-user.use-case.ts` | `GetCurrentUser` | Only if Q2 = B: the user plus their memberships |

`IssueSession` is a use case called by other use cases, because the conventions have no
"application service" folder and three use cases need the same code. It never opens its own
transaction: its input carries the caller's `IdentityRepositories` (the bag `asUser` hands to
`work`), so the token row commits or rolls back with the sign-in. Its input also carries
`emailVerified` from the user the caller has loaded, for the access token's claim (§3.10). Prisma cannot nest interactive
transactions. It adds the row before signing the access token, so a failed insert signs nothing.

Repository ports (`application/ports/repositories/`). Plain types declared in each file.

| File | Port | Methods (only what the use cases call) |
|---|---|---|
| `identity-lookup.repository.port.ts` | `IdentityLookupRepository` | Lookups before the user is known, each returning only a `UserId` or null: `findUserIdByEmail`, `findUserIdByRefreshTokenHash`, `findUserIdByExternalLogin`, `findUserIdByActionTokenHash` (Q3) |
| `user.repository.port.ts` | `UserRepository` | `findById`, `findByIdForUpdate` (row lock; resend's rate-limit count must not race), `add`, `save` (checks `version`; `VF_VERSION_CONFLICT` on a stale one) |
| `refresh-token.repository.port.ts` | `RefreshTokenRepository` | `findByHashForUpdate`, `add`, `save`, `revokeFamily(familyId, now)`, `revokeAllForUser(userId, now)` (Google takeover, Q8) |
| `action-token.repository.port.ts` | `ActionTokenRepository` | `findByHashForUpdate`, `add`, `save`, `markOpenTokensUsed(userId, purpose, now)`, `countCreatedSince(userId, purpose, since)` |
| `external-login.repository.port.ts` | `ExternalLoginRepository` | `add` (`VF_CONFLICT` when the Google account is already linked, or the user already has a Google login); in `IdentityRepositories` as `externalLogins` |
| `email-outbox.repository.port.ts` | `EmailOutboxRepository` | `enqueueVerificationEmail({ toEmail, verifyUrl })` (the adapter encrypts the payload) |
| `membership.repository.port.ts` | `MembershipRepository` | `findRole(workspaceId, userId)`, and `listForUser(userId)` if Q2 = B |

Service ports (`application/ports/services/`).

| File | Port | Job |
|---|---|---|
| `identity-transaction.port.ts` | `IdentityTransaction` | `asUser(userId, work)`: runs `work` with the repositories above in one database transaction with `app.user_id` set. Everything except the lookups runs inside it |
| `password-hasher.port.ts` | `PasswordHasher` | `hash(plain)`, `verify(hash, plain) → { valid, needsRehash }`, `verifyDummy(plain)` (same cost, always false) |
| `opaque-token-factory.port.ts` | `OpaqueTokenFactory` | `create() → { value, hash }` (256-bit random, base64url), `hashOf(value) → TokenHash` |
| `access-token-signer.port.ts` | `AccessTokenSigner` | `sign({ userId, sessionFamilyId, emailVerified }) → { token, expiresAt }` |
| `access-token-verifier.port.ts` | `AccessTokenVerifier` | `verify(token) → { userId, sessionFamilyId, emailVerified }`, or a typed failure `expired` / `invalid` |
| `google-identity.port.ts` | `GoogleIdentity` | `authorizationUrl({ state, nonce, codeChallenge })`, `exchangeCode({ code, codeVerifier, nonce }) → { outcome: "verified", profile: { subject, email, emailVerified, name \| null } }` or `{ outcome: "rejected" }` (bad code or ID token); a network failure or timeout throws `VF_DEPENDENCY_UNAVAILABLE` |
| `pkce-generator.port.ts` | `PkceGenerator` | `create() → { verifier, challenge }` (S256) |
| `oauth-state-sealer.port.ts` | `OAuthStateSealer` | `seal(state) → string`, `open(sealed) → state | null` (`expiresAt` inside; `open` does not check it, `CompleteGoogleSignIn` compares it with the clock) |
| `secret-comparer.port.ts` | `SecretComparer` | `equal(a, b)` in constant time |
| `clock.port.ts` | `Clock` | `now()` |
| `id-generator.port.ts` | `IdGenerator` | `newId()` (UUIDv7) |

Settings come through constructors as plain values from the module's `useFactory` (conventions
§5): `accessTokenTtlSeconds` (900), `refreshTokenTtlSeconds` (1,209,600 = 14 days),
`emailVerifyTtlSeconds` (86,400), `dashboardOrigin`, `verifyEmailPath` (`/verify-email`).

### 3.3 Outbound adapters (`src/modules/identity/infrastructure/`)

| File | Class | Implements | Notes |
|---|---|---|---|
| `prisma/repositories/prisma-identity-lookup.repository.ts` | `PrismaIdentityLookupRepository` | `IdentityLookupRepository` | Calls the SECURITY DEFINER functions with `$queryRaw` tagged templates only |
| `prisma/repositories/prisma-user.repository.ts` | `PrismaUserRepository` | `UserRepository` | `save` is `UPDATE … WHERE id = $1 AND version = $2` |
| `prisma/repositories/prisma-refresh-token.repository.ts` | `PrismaRefreshTokenRepository` | `RefreshTokenRepository` | `findByHashForUpdate` uses `SELECT … FOR UPDATE` |
| `prisma/repositories/prisma-action-token.repository.ts` | `PrismaActionTokenRepository` | `ActionTokenRepository` | Same lock pattern |
| `prisma/repositories/prisma-external-login.repository.ts` | `PrismaExternalLoginRepository` | `ExternalLoginRepository` | |
| `prisma/repositories/prisma-email-outbox.repository.ts` | `PrismaEmailOutboxRepository` | `EmailOutboxRepository` | Encrypts the payload with `packages/crypto` AES-256-GCM; associated data = row id + template (Q17) |
| `prisma/repositories/prisma-membership.repository.ts` | `PrismaMembershipRepository` | `MembershipRepository` | Q2: this task or Day 3 |
| `prisma/prisma-identity-transaction.ts` | `PrismaIdentityTransaction` | `IdentityTransaction` | Uses the foundation's `withUser` |
| `prisma/mappers/user.mapper.ts`, `refresh-token.mapper.ts`, `action-token.mapper.ts` | `UserMapper`, … | — | Prisma rows ↔ domain. Prisma types never leave `infrastructure/` |
| `crypto/argon2-password-hasher.ts` | `Argon2PasswordHasher` | `PasswordHasher` | Through `packages/crypto` only |
| `crypto/random-opaque-token-factory.ts` | `RandomOpaqueTokenFactory` | `OpaqueTokenFactory` | `packages/crypto` random + SHA-256 |
| `crypto/s256-pkce-generator.ts` | `S256PkceGenerator` | `PkceGenerator` | `packages/crypto` random + SHA-256 |
| `crypto/aes-gcm-oauth-state-sealer.ts` | `AesGcmOAuthStateSealer` | `OAuthStateSealer` | Q9 |
| `crypto/constant-time-secret-comparer.ts` | `ConstantTimeSecretComparer` | `SecretComparer` | `packages/crypto` compare |
| `jose/jose-access-tokens.ts` | `JoseAccessTokens` | `AccessTokenSigner`, `AccessTokenVerifier` | One pinned algorithm; `iss`, `aud`, `exp` required (Q4) |
| `openid/openid-client-google-identity.ts` | `OpenIdClientGoogleIdentity` | `GoogleIdentity` | Discovery from `https://accounts.google.com`; timeout on every call |
| `system/system-clock.ts` | `SystemClock` | `Clock` | |
| `system/uuidv7-id-generator.ts` | `UuidV7IdGenerator` | `IdGenerator` | Uses the foundation's `newUuidV7()` |

### 3.4 Database migration (`prisma/schema/identity.prisma` models, `prisma/migrations/<ts>_identity/`)
- The §2.3 tables through the Prisma schema. The generated SQL is committed and reviewed as SQL.
- Hand-written SQL in the same migration: `CREATE EXTENSION IF NOT EXISTS citext` (decided 8 Dec
  2026, testkit Q4: the superuser creates `citext` in `docker/postgres/init/01-databases.sql`,
  infrastructure code in AWS; the migrator gets no CREATE right on the database, and this line
  only fails loudly if the extension is missing); length and
  value CHECKs (`ck_users__display_name_length`, `ck_users__failed_login_count`, …); `ENABLE` and
  `FORCE ROW LEVEL SECURITY` on each identity table; the `own_identity` policies (USING and WITH
  CHECK); the SECURITY DEFINER lookup functions (Q3). Each function has
  `SET search_path = pg_catalog, public`, returns only `uuid`, is owned by `s4_migrator`, and has
  `EXECUTE` revoked from `PUBLIC` and granted to `s4_app` only.
- Grants for `s4_app`: SELECT, INSERT, UPDATE on the identity tables; DELETE on none (clean-up
  jobs are a later task). Logins themselves: foundation F11.
- Reversible: a `down.sql` beside it (database rule).

### 3.5 Inbound adapters (`src/modules/identity/interface/http/`)

Controllers (`controllers/`), each constructor parameter with an explicit `@Inject()` (foundation
§4.3):
- `auth.controller.ts` → `AuthController`: signup, login, refresh, logout (`@Public()`).
- `email-verification.controller.ts` → `EmailVerificationController`: verify (`@Public()`), resend
  (authenticated, `@AllowUnverified()`).
- `google-auth.controller.ts` → `GoogleAuthController`: start, callback (`@Public()`).
- `me.controller.ts` → `MeController` (only if Q2 = B).

Schemas (`schemas/`, class-validator; the foundation's global pipe enforces `whitelist` and
`forbidNonWhitelisted`): `sign-up.request.ts`, `sign-in.request.ts`, `verify-email.request.ts`,
`start-google-sign-in.request.ts` (query), `google-callback.request.ts` (query),
`session.response.ts`, `email-verified.response.ts`, `me.response.ts` (Q2).

Presenters (`presenters/`): `session.presenter.ts` (`toSessionResponse()`), `user.presenter.ts`
(adds the `usr_` prefix, Q14).

Cookies (`cookies/`, a new sub-folder kind inside `interface/http/`):
`refresh-token.cookie.ts` (set, read, clear; attributes from Q6) and `oauth-state.cookie.ts`
(attributes from Q9). Parsing uses the foundation's `@fastify/cookie` registration.

Origin check: refresh and logout reject a request whose `Origin` is not `DASHBOARD_ORIGIN`
(Q6), in the controller before the use case.

### 3.6 Proposed wire shapes (to confirm in Q14)
- `POST /auth/signup` body `{ email, password, display_name }` → 201
  `{ user: { id, email, display_name, email_verified_at }, access_token, token_type: "Bearer", expires_in }`
  plus the refresh cookie (Q12 decided: signup signs in). The session is restricted until the
  email is verified (§3.10); the dashboard reads `email_verified_at: null` and shows P34.
- `POST /auth/login` body `{ email, password }` → 200 the same body as signup
  (`{ user, access_token, token_type, expires_in }`, §3.10: the dashboard needs
  `email_verified_at` to choose P34) plus the refresh cookie.
- `POST /auth/refresh` (no body; cookie) → 200 the same shape plus a new cookie.
- `POST /auth/logout` (cookie) → 204, cookie cleared.
- `POST /auth/email/verify` body `{ token }` → 200 `{ email_verified_at }`.
- `POST /auth/email/resend` (Bearer) → 202, no body.
- `GET /auth/google/start?return_to=/w/…` → 302 `Location: https://accounts.google.com/…`, state cookie.
- `GET /auth/google/callback?code&state` → 302 `Location: {dashboard}{return_to}`, refresh cookie
  set, state cookie cleared. The dashboard then calls `/auth/refresh` for an access token, so no
  token ever appears in a URL.
- Link in the email: `{DASHBOARD_ORIGIN}/verify-email?token=…` (uiux.md P33).

### 3.7 Wiring
- `src/modules/identity/identity.module.ts` → `IdentityModule`, per the foundation template:
  `Symbol` port tokens in the file, adapters bound with `useFactory`, use cases built with
  `useFactory`, secrets revealed only inside factories.
- `src/modules/identity/index.ts`: exports `IdentityModule` and the use cases.
- `src/app.module.ts` **[HRZ]**: imports `IdentityModule`; replaces the foundation's deny-all
  bindings. `REQUEST_AUTHENTICATOR` is built from `AuthenticateAccessToken` and
  `WORKSPACE_AUTHORIZER` from `AuthorizeWorkspaceAction`. Two provider lines, no other change to
  the foundation.
- Config fields added to `shared/infrastructure/config/control-plane-config.ts`:
  `ACCESS_TOKEN_SIGNING_KEY` (secret, Q4), `OAUTH_STATE_KEY` (secret), `EMAIL_PAYLOAD_KEY` (secret,
  Q17), `GOOGLE_CLIENT_ID` (string), `GOOGLE_CLIENT_SECRET` (secret), `GOOGLE_REDIRECT_URI` (url),
  `ACCESS_TOKEN_TTL_SECONDS` (int, default 900, 60–3600). There is no setting that turns off
  `Secure` cookies: browsers accept them on `http://localhost`.
  Decided 9 Dec 2026 (step 34): `REFRESH_TOKEN_TTL_SECONDS` and `EMAIL_VERIFY_TTL_SECONDS` are
  dropped; the lifetimes stay domain constants (`REFRESH_TOKEN_LIFETIME_DAYS`,
  `ACTION_TOKEN_LIFETIME_MINUTES`). The three keys are standard base64 of exactly 32 bytes
  (`openssl rand -base64 32`), checked strictly at startup; `GOOGLE_REDIRECT_URI` is https, or
  http only on `localhost`. Access-token issuer and audience are constants in
  `identity.module.ts`, not settings. Until the Day 3 memberships table (Q2 = A),
  `MembershipRepository` is bound to `NoMembershipsRepository` (always null), so every
  workspace route is denied.
  Decided 9 Dec 2026 (step 35): the guard bindings go through two small adapters in
  `interface/http/guards/` (`IdentityRequestAuthenticator`, `IdentityWorkspaceAuthorizer`),
  exported by `IdentityModule`. `AppOverrides` gains two test-only seams, `memberships` and
  `googleIdentity` (`IdentityModule.withOverrides`), so e2e 8 can show viewer 403 / admin 200
  through the real authenticator and authorizer, and e2e 7 and 10 can complete a Google sign-in
  with a fake `GoogleIdentity`. The openid-client adapter keeps its own test against the fake
  issuer.

### 3.8 `packages/crypto` (new) **[HRZ]**
Wrappers over `node:crypto` plus one Argon2id library. No new algorithms.
- `src/random.ts`: `randomToken(byteLength = 32)` → base64url string (`randomBytes`).
- `src/digest.ts`: `sha256(data)` → `Uint8Array` (32 bytes).
- `src/compare.ts`: `constantTimeEqual(a, b)`: false on different lengths, then `timingSafeEqual`.
- `src/password.ts`: `hashPassword(plain)`, `verifyPassword(encoded, plain) → { valid, needsRehash }`,
  Argon2id with the Q10 parameters as constants in this file.
- `src/aead.ts`: `seal(key, plaintext, associatedData)` / `open(...)`: AES-256-GCM, 12-byte random
  nonce, 16-byte tag (the same layout as `upstream_credentials` in the DB doc). `open` returns null
  on any failure, never partial plaintext.
- `src/index.ts` exports these only. Coverage gate 85% (testing.md). Known-answer tests: RFC 9106
  Argon2id vector, NIST AES-GCM vectors, SHA-256 of `"abc"`.
- Exported functions get one-line TSDoc for units and failure behaviour (comments.md: exported
  contracts in `packages/*`). Security reasons in code start with `Security:`, for example
  `// Security: false on a length mismatch before timingSafeEqual, which throws on unequal lengths.`

### 3.9 Fakes, builders and tests

Fakes (`test/fakes/identity/`), hand-written classes that implement the ports:
- `repositories/`: `in-memory-identity-store.ts` (shared maps, so the fakes see one "database"),
  `in-memory-identity-lookup.repository.ts`, `in-memory-user.repository.ts`,
  `in-memory-refresh-token.repository.ts`, `in-memory-action-token.repository.ts`,
  `in-memory-external-login.repository.ts`, `in-memory-email-outbox.repository.ts`,
  `in-memory-membership.repository.ts`.
- `services/`: `in-memory-identity-transaction.ts` (snapshots the store and restores it if `work`
  throws, so tests can prove "nothing was written"), `fake-password-hasher.ts` (records calls,
  including dummy verifies), `fixed-clock.ts`, `sequential-id-generator.ts`,
  `fake-opaque-token-factory.ts`, `fake-access-tokens.ts`, `fake-google-identity.ts`,
  `fake-pkce-generator.ts`, `fake-oauth-state-sealer.ts`, `plain-secret-comparer.ts`.

Builders: `test/builders/identity/user.builder.ts` (`aUser().verified().withPassword("…").build()`),
`refresh-token.builder.ts`.

Where tests go:
- Unit: beside each domain file, use case and `packages/crypto` file (`*.test.ts`).
- Integration (real Postgres through the foundation's Testcontainers setup):
  `test/integration/identity/prisma/*.int.test.ts` mirroring `src/modules/identity/infrastructure/`,
  and `test/integration/migrations/identity-rls.int.test.ts`.
- Interface: `src/modules/identity/interface/http/controllers/*.test.ts` through the Nest testing
  module, with real use cases over fakes.
- E2E: `test/e2e/identity/*.e2e.test.ts` with the foundation's `aTestApp()` and real Postgres; only
  `GoogleIdentity` is replaced (Google is the third-party edge, Q18).

### 3.10 Email verification gate (decided 8 Dec 2026)

Nobody gets into the product (Create workspace, Get started, anything in a workspace) before
verifying their email. Signup and sign-in still give a session (Q12), but for an unverified user
it is **restricted**: it reaches only the verification routes.

- **Claim.** The access token carries `email_verified` (boolean). `IssueSession` takes it from the
  user its caller loaded; `RefreshSession` reads the user's current state on every rotation, so
  the first refresh after verifying gives an unrestricted token. Google users are verified from
  the start, so their sessions are never restricted.
- **Principal.** The foundation's `Principal` gains `emailVerified: boolean`.
  `AuthenticateAccessToken` fills it from the claim.
- **Guard (deny by default).** After authenticating, `AuthenticationGuard` refuses an unverified
  principal with 403 `VF_EMAIL_NOT_VERIFIED`, unless the route is marked `@AllowUnverified()`.
  Anything but `emailVerified === true` counts as unverified, so a missing or malformed value
  denies. A route added later without the mark is blocked for unverified users, never open
  (the same reasoning as `@Public()`).
- **`@AllowUnverified()`** (new decorator in `shared/interface/http/decorators/`): only on resend
  (`POST /auth/email/resend`) and `GET /me` (if Q2 = B). Refresh, logout and verify are already
  `@Public()`. The startup route-policy check refuses a route marked both `@Public()` and
  `@AllowUnverified()` (the second mark would mean nothing), and a route marked both
  `@AllowUnverified()` and `@RequireWorkspaceAction()` (workspace work needs a verified email).
- **Verify never signs in.** `VerifyEmail` stays `@Public()` and returns only
  `{ email_verified_at }`. The session comes from the password or Google, never from the
  emailed link, so a forwarded or scanned link cannot open the account. The dashboard tab that is
  waiting calls `/auth/refresh` (on a "Continue" button, or when P33 reports success in the same
  browser) to get an unrestricted token.
- **Stale claims.** After verifying, an old access token still says unverified until the next
  refresh (at most 15 minutes): stale in the safe direction. A later email change that clears
  verification would leave `true` for up to 15 minutes, the same window accepted for sign-out (Q4).
- **Dashboard (uiux.md F1, P34).** Signup → P34 "Verify your email" (address shown, Resend
  button, sign out). Any `VF_EMAIL_NOT_VERIFIED` response, or a sign-in whose user has
  `email_verified_at: null`, shows P34 again. After verifying → Create workspace (P04).

## 4. Data flows (the security-relevant ones)

**Sign in.** `findUserIdByEmail` (SECURITY DEFINER). If null: `verifyDummy`, then
`VF_INVALID_CREDENTIALS`. Else `asUser(id)`: load the user. If locked: `verifyDummy`, then
`VF_ACCOUNT_LOCKED` (Q11), without checking the real password or counting the attempt. If no
password: `verifyDummy`, `VF_INVALID_CREDENTIALS`. Else verify. On failure `recordFailedLogin` and
save, **commit**, then `VF_INVALID_CREDENTIALS` (like refresh reuse, the transaction returns a
"failed" result and the use case throws after it, so the count is not rolled back). On success
`recordSuccessfulLogin`, `upgradePasswordHash` if `needsRehash`, save, and `IssueSession` in the
same transaction.

**Refresh.** Read the cookie → `hashOf` → `findUserIdByRefreshTokenHash`. If null:
`VF_UNAUTHENTICATED`. Else `asUser(id)`: `findByHashForUpdate` (row lock), then
`RefreshTokenRotation.decide`:
- `reused` → `revokeFamily`, **commit**, then fail with `VF_REFRESH_REUSED`. The revoke must be
  committed even though the request fails, so the use case returns a "reused" result from the
  transaction and throws after it.
- `expired` → `VF_UNAUTHENTICATED`, cookie cleared.
- `rotate` → new token row (same family, new 14-day expiry), `markReplacedBy` on the old one, new
  access token.

Two concurrent refreshes with the same token: the second waits on the row lock, then sees
`replaced_by_id` and is treated as reuse (Q7).

**Google callback.** Open the sealed state cookie (null → `VF_OAUTH_STATE_INVALID`), compare
`state` in constant time, clear the cookie in every outcome, then `exchangeCode` with the PKCE
verifier and nonce. Then:
1. `findUserIdByExternalLogin("google", sub)` → if found, sign in that user.
2. Else, if `emailVerified` is false → refuse.
3. Else `findUserIdByEmail` → link or take over as Q8 decides.
4. Else create the user and the external login.

Finally `IssueSession` and a 302 to `return_to`.

## 5. Step list (one commit each)

Commit format: `<area>: <what> (spec: s4-sign-in)`. **[DEP]** = needs approval in Q16 first.
Start only after `s4-foundation.md` is done. Order: domain → use cases with fakes and tests →
outbound adapters → inbound adapters → wiring.

Prerequisites
1. **errors: auth error codes.** The §2.4 codes in `catalog.yaml`, with catalog tests for status
   and `retryable`.
2. **crypto: random, sha256, constant-time compare** [HRZ]. New package, tests first, known answers.
3. **crypto: Argon2id** [HRZ] [DEP]. `hashPassword`, `verifyPassword`, `needsRehash`; RFC 9106
   vector; parameters per Q10.
4. **crypto: AES-256-GCM with associated data** [HRZ]. `seal`/`open`; NIST vectors; tamper tests.

Domain
5. **identity: value objects** [HRZ*]. The eight §3.1 value objects other than `Role` and
   `WorkspaceAction` (those come in step 9), with tests.
6. **identity: User entity and LockoutPolicy** [HRZ*].
7. **identity: RefreshToken entity and RefreshTokenRotation** [HRZ*].
8. **identity: ActionToken and ExternalLogin entities** [HRZ*].
9. **identity: roles** [HRZ*]. `Role`, `WorkspaceAction`, `RolePermissions`, with a test that
   walks every cell of the §2.2 table.

Use cases (each with its ports, fakes and failing tests first, via `/new-use-case`)
10. **identity: IssueSession** [HRZ*]. Ports: `RefreshTokenRepository`, `AccessTokenSigner`,
    `OpaqueTokenFactory`, `IdGenerator`, `Clock`, `IdentityTransaction`.
11. **identity: SignUpWithPassword** [HRZ*]. Ports: `UserRepository`, `ActionTokenRepository`,
    `EmailOutboxRepository`, `PasswordHasher`, `IdentityLookupRepository`.
12. **identity: SignInWithPassword** [HRZ*].
13. **identity: RefreshSession** [HRZ*].
14. **identity: SignOut** [HRZ*].
15. **identity: VerifyEmail** [HRZ*].
16. **identity: ResendVerificationEmail** [HRZ*].
16a. **errors: `VF_EMAIL_NOT_VERIFIED`** (403, not retryable) in `catalog.yaml`, with the catalog
    test (§3.10).
16b. **identity: `email_verified` claim** [HRZ*]. `AccessTokenSigner` claims, `IssueSession`
    input, `RefreshSession` reads the user, callers of `IssueSession` pass it; tests first
    (amends steps 10–13).
17. **identity: AuthenticateAccessToken** [HRZ*]. Port: `AccessTokenVerifier`. Returns
    `emailVerified`.
17a. **shared: `@AllowUnverified()` and the verified check** [HRZ: `shared/interface/http`].
    `Principal.emailVerified`, the check in `AuthenticationGuard`, the two route-policy refusals
    in §3.10, deny-all authenticators unchanged; guard tests first.
18. **identity: AuthorizeWorkspaceAction** [HRZ*]. Port: `MembershipRepository`.
19. **identity: StartGoogleSignIn** [HRZ*]. Ports: `GoogleIdentity`, `PkceGenerator`,
    `OAuthStateSealer`.
20. **identity: CompleteGoogleSignIn** [HRZ*]. Ports: `ExternalLoginRepository`, `SecretComparer`.

Outbound adapters
21. **prisma: identity migration** [HRZ: migrations]. Models in `prisma/schema/identity.prisma`
    (foundation F21); CHECKs, indexes, RLS, SECURITY DEFINER functions and grants as SQL in the
    migration; `down.sql`; RLS integration tests.
22. **identity: Prisma user and lookup repositories** [HRZ*], with mappers and integration tests.
23. **identity: Prisma refresh-token repository** [HRZ*]. Row lock and the concurrent-refresh test.
24. **identity: Prisma action-token and email-outbox repositories** [HRZ*]. Encrypted payload test.
25. **identity: Prisma external logins and identity transaction** [HRZ*] (and memberships if Q2 = B).
26. **identity: crypto adapters** [HRZ*]. Password hasher, token factory, PKCE, state sealer,
    comparer (thin tests over `packages/crypto`).
27. **identity: jose access tokens** [HRZ*] [DEP: jose].
28. **identity: openid-client Google adapter** [HRZ*] [DEP: openid-client]. Integration test
    against a local fake issuer (Q18), 5-second timeout (Q8).
29. **identity: system clock and id generator** [HRZ*].

Inbound adapters
30. **identity: auth controller** [HRZ*]. Signup, login, refresh, logout, schemas, presenters,
    refresh cookie, origin check; Nest testing-module tests over fakes.
31. **identity: email verification controller** [HRZ*].
32. **identity: Google controller and state cookie** [HRZ*].
33. **identity: GET /me** [HRZ*] (only if Q2 = B).

Wiring
34. **identity: IdentityModule and index.ts** [HRZ*]. Config fields added to the S4 schema.
35. **app: bind identity to the global guards** [HRZ]. Replace the deny-all bindings in
    `app.module.ts`; e2e suite against real Postgres, including the log scan.
36. Not a commit: `/review`, `/ship-check`, CURRENT.md, PR.

## 6. Threat notes

| What an attacker or a buggy agent could do | Defence |
|---|---|
| Guess passwords (brute force, credential stuffing) | Argon2id cost; lockout after 5 failures (doc); the same 401 for every failure; WAF rate rules at the edge (HLD); an app-level rate limit is Q11 |
| Learn which emails have accounts from login timing or messages | Unknown email and Google-only account run a dummy Argon2 verify and return the same `VF_INVALID_CREDENTIALS` body. A locked account returns `VF_ACCOUNT_LOCKED` (Q11), so failing 5 times reveals that an account exists; accepted, since signup's documented 409 reveals it in one request (Q12) |
| Keep guessing during a lock | The lock is checked before the password, and the real password is never checked while locked, so the answer is the same for a right and a wrong password |
| Steal a refresh token and use it | Rotation on every use; reuse revokes the whole family (`VF_REFRESH_REUSED`); HttpOnly + Secure cookie scoped to `/api/v1/auth`; only the SHA-256 is stored |
| Race two refreshes with one token so both succeed | Row lock (`SELECT … FOR UPDATE`) in one transaction; the second sees `replaced_by_id` → reuse |
| Read the database (leaked backup, SQL injection elsewhere) | Tokens stored as SHA-256 of 256-bit random values; passwords as Argon2id; email payload encrypted and cleared after sending (Day 3); all SQL parameterised (`$queryRaw` tagged templates only) |
| Forge an access token (alg `none`, HS/RS confusion, `kid` tricks) | One pinned algorithm and key in `jose`; `iss`, `aud`, `exp` required; nothing in the token header picks the key |
| Cross-site request to `/auth/refresh` or `/auth/logout` riding the cookie (CSRF) | SameSite=Strict, an exact `Origin` check against `DASHBOARD_ORIGIN`, the foundation's single-origin CORS (Q6). Refresh returns the token in the body, which other origins cannot read |
| Open redirect through `return_to` | `ReturnPath` accepts only a same-site path; the final URL is `DASHBOARD_ORIGIN + path` |
| OAuth login CSRF, code injection, replayed callback | `state` in a sealed, single-use, 10-minute cookie, compared in constant time; PKCE S256; `nonce` checked in the ID token; `redirect_uri` fixed in config |
| Pre-hijack an account: sign up with the victim's email before they ever use Google | Q8: an unverified password account is taken over (password removed, stamp changed, sessions revoked) when the real owner signs in with a verified Google email |
| Sign in with a Google account whose email Google has not verified | Refused unless `email_verified` is true |
| Brute force or replay a verification link | 256-bit token, hashed, single use, 24-hour expiry, a newer token marks older ones used, 3 per hour |
| Leak tokens or passwords into logs | The foundation's redacting logger and route-pattern-only request log (the callback query holds `code`); tokens only in POST bodies and cookies; `PlainPassword` prints as `[redacted]` |
| Huge password to burn CPU in Argon2 (DoS) | Maximum length checked by the schema before hashing (Q10); the foundation body limit |
| Use the product with an email you do not own (sign up with someone else's address) | Restricted session until verified (§3.10): every authenticated route except resend and `/me` answers `VF_EMAIL_NOT_VERIFIED`, deny by default, so a new route cannot forget the check |
| Turn the emailed verify link into a login (forwarded mail, a link scanner) | Verify never issues a session; only the password or Google does (§3.10) |
| Mass assignment (`email_verified_at` in the signup body) | The foundation pipe forbids unknown fields; use case inputs list fields one by one |
| Read another user's tokens through a bug in a query | `app.user_id` RLS on every identity table, `FORCE ROW LEVEL SECURITY`, the app login does not own the tables (foundation startup check); SECURITY DEFINER functions return only a user ID |
| Act in a workspace you are not a member of | Membership looked up on every request; missing membership → `VF_FORBIDDEN` (api.md: "403 `VF_FORBIDDEN` not a member") |
| Lock a victim out by failing their logins on purpose | The lock is time-bound (Q11); Google sign-in still works; an accepted risk to confirm |
| A coding agent weakens a check to make a test pass | Tests first for every row above; zones reviewed by hand; CLAUDE.md rule 5 |

## 7. Failure behaviour (fail closed)

General failures (config, database down, unknown errors, bad input, shutdown) follow
`s4-foundation.md` §7. Specific to sign-in:

| Situation | Behaviour |
|---|---|
| Postgres fails mid-request | 503 `VF_DEPENDENCY_UNAVAILABLE`; no token and no cookie issued; the transaction rolls back |
| Outbox insert fails during signup or resend | The whole transaction rolls back: no user without a verification email, no token without its email |
| Argon2 library throws | 500; never treated as a valid password |
| Access token malformed, bad signature, wrong `iss`/`aud`, unknown algorithm | 401 `VF_UNAUTHENTICATED` |
| Access token expired | 401 `VF_TOKEN_EXPIRED` (api.md `/me` example); the dashboard refreshes |
| Refresh cookie missing or unknown | 401 `VF_UNAUTHENTICATED`, cookie cleared |
| Refresh token reused | Family revoked and committed, then 401 `VF_REFRESH_REUSED`, cookie cleared |
| Google slow or down (discovery, token, JWKS) | Timeout (Q8); 503 `VF_DEPENDENCY_UNAVAILABLE` or a redirect to `/login?error=…` (Q8); no user created |
| Google returns `error=access_denied`, or the state cookie is missing, expired or different | 400 `VF_OAUTH_STATE_INVALID` (or the Q8 redirect); state cookie cleared |
| Google rejects the code, or the ID token fails a check (nonce, audience, signature) | 400 `VF_OAUTH_STATE_INVALID` (or the Q8 redirect); no user created |
| Google says the email is not verified and no login is linked to the subject | 400 `VF_OAUTH_EMAIL_UNVERIFIED` (or the Q8 redirect); no user created |
| Membership lookup fails | Denied, never allowed |

## 8. Test list (unhappy paths first)

### `packages/crypto`
1. `constantTimeEqual returns false for different lengths`
2. `constantTimeEqual returns false for one differing byte, true for equal input`
3. `randomToken gives 43 base64url characters for 32 bytes and never repeats in 10,000 draws`
4. `sha256 matches the known digest of "abc"`
5. `verifyPassword returns invalid for a wrong password`
6. `verifyPassword returns invalid (does not throw) for a malformed encoded hash`
7. `verifyPassword reports needsRehash for a hash made with weaker parameters`
8. `hashPassword output starts with $argon2id$ and differs for the same password (salt)`
9. `Argon2id matches the reference implementation's test vector` (phc-winner-argon2 `test.c`:
   "password", salt "somesalt", m=64 MiB, t=2, p=1. The RFC 9106 vector needs associated data,
   which `@node-rs/argon2` does not support)
10. `hashPassword and verifyPassword treat the NFC and NFD forms of a password as the same`
11. `open returns null when ciphertext, tag, nonce or associated data is changed by one bit`
12. `open returns null for a wrong key`
13. `seal uses a fresh 12-byte nonce each time`
14. `AES-GCM matches the NIST test vectors`

### Domain
1. `EmailAddress rejects empty, over 254 chars, no @, spaces and control characters`
2. `PlainPassword rejects 11 characters and accepts 12`
3. `PlainPassword rejects a password over the maximum length`
4. `PlainPassword never shows its value in String(), JSON.stringify or template strings`
5. `ReturnPath rejects https://evil.com, //evil.com, /\evil.com, javascript:alert(1), an empty string and control characters`
6. `ReturnPath accepts /w/ws_1/agents?tab=keys`
7. `User locks on the 5th failed login, not the 4th`
8. `User stays locked until locked_until passes`
9. `User success resets the failure count and the lock`
10. `User created from Google is verified and has no password`
11. `User takeover by verified Google removes the password and changes the security stamp`
12. `RefreshTokenRotation returns reused for a replaced token, even when it is also expired`
13. `RefreshTokenRotation returns reused for a revoked token`
14. `RefreshTokenRotation returns expired at exactly expires_at`
15. `ActionToken refuses a used token, an expired token and the wrong purpose`
16. `RolePermissions matches every cell of the api.md Roles table`
17. `RolePermissions denies an unknown role or action`

### Use cases (unit, with fakes)
SignInWithPassword
1. `fails with VF_INVALID_CREDENTIALS for an unknown email and still runs a dummy verify`
2. `fails the same way for a Google-only user and runs a dummy verify`
3. `fails with VF_ACCOUNT_LOCKED for a locked user, right or wrong password, without checking the real password or counting the attempt`
4. `counts a failed attempt and locks on the 5th`
5. `issues no session on any failure`
6. `rehashes the password when needsRehash is true`
7. `starts a new token family on success`

SignUpWithPassword
1. `fails with VF_CONFLICT for an email that exists in any letter case`
2. `rejects a short password before hashing it`
3. `writes nothing when the outbox insert fails`
4. `stores only the hash of the verification token, and the outbox payload carries the link`
5. `creates an unverified user`

RefreshSession
1. `fails with VF_UNAUTHENTICATED for an unknown token`
2. `revokes the whole family and fails with VF_REFRESH_REUSED when a rotated token is replayed`
3. `keeps the family revoked after the failing request (the revoke is committed)`
4. `the new token from before the reuse no longer works`
5. `fails for an expired token`
6. `fails for a token whose family was revoked by sign-out`
7. `rotates: old token points to the new one, same family, new 14-day expiry`

SignOut
1. `fails with VF_UNAUTHENTICATED without a cookie`
2. `revokes every token in the family, not other families of the same user`

VerifyEmail
1. `fails with VF_TOKEN_INVALID for an unknown, used or expired token`
2. `fails for a password_reset token`
3. `sets email_verified_at and marks the token used`
4. `a second use of the same link fails`
5. `an already verified user with a valid unused token gets success, the token is used and the first verification time is kept` (Q13)
6. `issues no session` (§3.10)

Email verified claim (step 16b)
1. `signup signs an access token with emailVerified false`
2. `sign-in signs emailVerified from the user (false for an unverified user, true for a verified one)`
3. `refresh after verifying signs emailVerified true for the same family`

Verification gate (step 17a, guard tests)
1. `an unverified principal gets 403 VF_EMAIL_NOT_VERIFIED on an unmarked route`
2. `a principal whose emailVerified is missing or not exactly true is treated as unverified`
3. `an unverified principal passes on an @AllowUnverified route`
4. `a verified principal passes on an unmarked route`
5. `startup refuses a route marked both @Public and @AllowUnverified`
6. `startup refuses a route marked both @AllowUnverified and @RequireWorkspaceAction`

ResendVerificationEmail
1. `fails with VF_ALREADY_VERIFIED for a verified user`
2. `fails with VF_RATE_LIMITED on the 4th request within an hour`
3. `marks older open tokens used, so the old link stops working`

AuthenticateAccessToken
1. `fails with VF_UNAUTHENTICATED for a malformed or wrongly signed token`
2. `fails with VF_TOKEN_EXPIRED for an expired token`
3. `returns the user and session family`

AuthorizeWorkspaceAction
1. `fails with VF_FORBIDDEN when the user has no membership in the workspace`
2. `fails with VF_FORBIDDEN for a viewer managing agents`
3. `fails for an admin archiving the workspace`
4. `allows a viewer to start an audit export`
5. `a membership in workspace A gives nothing in workspace B`
6. `knownActions lists exactly the eight api.md actions`

StartGoogleSignIn
1. `rejects a return_to that is not a same-site path`
2. `seals state, nonce, verifier and return_to with a 10-minute expiry`

CompleteGoogleSignIn
1. `fails with VF_OAUTH_STATE_INVALID when the cookie is missing, expired or cannot be opened`
2. `fails when the state differs from the cookie's`
3. `fails when Google says the email is not verified`
4. `creates no user when the code exchange fails`
5. `signs in the user already linked to this Google subject`
6. `links a verified password account with the same email` (Q8)
7. `takes over an unverified password account: password removed, sessions revoked` (Q8)
8. `creates a verified user and an external login for a new email`

### Integration (`test/integration/`, real Postgres)
1. `identity RLS: user A's context cannot read, update or insert user B's rows in users, refresh_tokens or user_external_logins`
2. `identity RLS: a query without app.user_id returns no identity rows`
3. `lookup functions return only a uuid and cannot be called by PUBLIC`
4. `users: email uniqueness ignores letter case (citext)`
5. `users: save with a stale version fails with VF_VERSION_CONFLICT`
6. `refresh tokens: two concurrent rotations of one token give one rotate and one reuse`
7. `email outbox: payload_enc does not contain the token or link in plain text, and decrypts only with the right associated data`
8. `action tokens: countCreatedSince counts only this user's tokens of this purpose`
9. `resend: two concurrent resends with 2 verify tokens in the last hour give one success and one VF_RATE_LIMITED` (decided 8 Dec 2026; written at step 25, with the real transaction adapter)

### Interface and e2e
1. `login: wrong password and unknown email give byte-identical bodies (except request_id)`
2. `refresh cookie has HttpOnly, Secure, SameSite=Strict, Path=/api/v1/auth and the Q6 Max-Age`
3. `refresh from a foreign Origin is refused`
4. `refresh reuse returns 401 VF_REFRESH_REUSED and clears the cookie`
5. `google start with return_to=//evil.com returns 400 VF_VALIDATION_FAILED`
6. `google callback without the state cookie redirects to /login?error=VF_OAUTH_STATE_INVALID` (Q8, 9 Dec)
7. `google callback redirects to the dashboard with no token in the Location URL`
8. `after binding identity, a fixture workspace route denies a viewer and allows an admin`
9. `resend without a bearer token returns 401 VF_UNAUTHENTICATED`
10. `log scan: after a full signup, login, refresh, verify and Google flow, no captured log line contains the password, any token, the OAuth code or a cookie value`
11. `happy path: signup → verify → login → refresh → logout`
12. `after signup, a fixture route without @AllowUnverified returns 403 VF_EMAIL_NOT_VERIFIED; resend works`
13. `after verifying, refresh gives a token that passes the same fixture route, with no new sign-in`

## 9. New dependencies (each needs approval)

Nest, Fastify plugins, class-validator, Prisma and Testcontainers are in `s4-foundation.md` §9.
This spec adds:

| Dependency | Where | Why | Maintenance (check release dates before approving) |
|---|---|---|---|
| `jose` | S4 | Access-token JWTs, named in the DB doc | panva, active, no dependencies |
| `openid-client` | S4 | Google OIDC with PKCE, named in the DB doc | panva, active |
| Argon2id: `argon2` **or** `@node-rs/argon2` **or** Node 24's built-in `crypto.argon2` | `packages/crypto` | Node 22 has no Argon2 | `argon2` (node-argon2): active, native addon with prebuilt binaries, needs an `allowBuilds` entry. `@node-rs/argon2`: Rust via napi-rs, per-platform prebuilt packages, no install script, fewer releases. Built-in: no dependency, but moves the repo to Node 24; check that API's stability level |

## 10. Verification per step
- Every step: `pnpm turbo run typecheck lint test --filter=@vetoflux/control-plane` (and the touched
  package), `pnpm depcruise`. Paste the result (CLAUDE.md rule 4).
- Steps 21–25 and 35: also `test:integration` with Docker running.
- Negative checks (by hand, never committed): a domain file importing `@prisma/client` fails
  `domain-is-pure`; removing the `FOR UPDATE` makes the concurrent-refresh test fail; removing the
  dummy verify makes the timing test (call count on the fake hasher) fail; binding the deny-all
  authenticator back makes the happy-path e2e fail.

## 11. Things this spec decided (correct them if wrong)
- Expired refresh tokens return `VF_UNAUTHENTICATED`, not `VF_TOKEN_EXPIRED` (the catalog says
  that code is for access tokens).
- Reuse is checked before expiry, so an expired stolen token still revokes its family.
- A token whose family was revoked (sign-out) is treated as reused: `VF_REFRESH_REUSED`, and the
  family revoke runs again as a no-op (step 13; `RefreshTokenRotation` from step 7).
- `findUserIdByRefreshTokenHash` returns the owner whatever the token's state (rotated, revoked,
  expired); a lookup that skipped used tokens would make reuse detection impossible. The
  step 21 SECURITY DEFINER function must not filter on state.
- Sign-out revokes the family of any token presented, whatever its state (rotated, expired,
  already revoked; the first revoke time is kept). No cookie or an unknown token gives
  `VF_UNAUTHENTICATED`; the controller clears the cookie either way (step 14).
- Missing membership → 403 `VF_FORBIDDEN` (api.md Members row), not 404.
- `email_outbox.workspace_id` is created without its FK until `workspaces` exists.
- Verify email needs no sign-in (the link may be opened on another device); resend needs one.
- Decided 8 Dec 2026: no entry before email verification (§3.10). Signup and sign-in give a
  restricted session; `@AllowUnverified()` marks the few routes it reaches; verify never signs
  in; the access token carries `email_verified`. Replaces the uiux.md banner and api.md's
  "unverified users can sign in but cannot create agent keys"; both docs updated.

## 12. Open questions

Foundation questions (build and run, error shape, test infrastructure, log redaction, proxy hops,
database logins) are in `s4-foundation.md` §11.

1. **Decided (7 Dec 2026):** CLAUDE.md and CODEOWNERS now name `src/modules/identity/` and
   `src/shared/interface/http/guards/` instead of `src/auth/`. **Review-zone path.** CLAUDE.md and CODEOWNERS name `apps/control-plane/src/auth/`, but the code
   lives in `src/modules/identity/` (and the guards in `src/shared/interface/http/guards/`, see
   foundation F14). Will you update the zone (your edit; both files are zones)? This was
   monorepo-skeleton Q17, still open.
2. **Decided (8 Dec 2026): (A).** **How much of "roles" lands now?** (A) Recommended: the role model, `AuthorizeWorkspaceAction`
   and its binding to the foundation guard, tested with a fake `MembershipRepository`; the
   `workspaces`/`memberships` tables, the Prisma adapter and `GET /me` come on Day 3. Until then
   the real authorizer finds no memberships and denies every workspace route. (B) Create
   `workspaces` and `memberships` now (without `active_policy_version_id`'s FK, since
   `policy_versions` does not exist yet) and ship `GET /me`.
3. **Decided (8 Dec 2026):** four lookup functions as recommended; `user_action_tokens` in
   `own_identity`; `email_outbox` insert-only for `s4_app` (§2.3). Q2 decided the same day: (A),
   tables and `GET /me` on Day 3. **RLS for lookups before the user is known.** The doc gives one SECURITY DEFINER function (by
   email). Refresh, Google and verify also need one. Recommended: four functions, each returning
   only `user_id`. Also: add `user_action_tokens` to `own_identity`? Which RLS does
   `email_outbox` get (insert under the user's context; the Day 3 worker as `s4_system`)?
4. **Decided (8 Dec 2026): HS256 with one secret (`ACCESS_TOKEN_SIGNING_KEY`, at least 32
   bytes); claims `iss`, `aud`, `sub`, `sid`, `jti`, `iat`, `exp` and `email_verified`; code in the
   S4 `jose` adapter; a token stays valid up to 15 minutes after sign-out (no per-request session
   check). The secret never leaves S4: a service that can verify an HS256 token can also mint one,
   so another verifier (S1, S3) needs a move to EdDSA first.** **Access-token format.** EdDSA (Ed25519 key pair in config) or HS256 (one secret)? Only S4
   verifies these today. Claims `iss`, `aud`, `sub`, `sid` (family id), `jti`, `iat`, `exp`?
   Code in an S4 `jose` adapter (recommended) or `packages/auth`? Sign-out and a later password
   reset leave an access token valid for up to 15 minutes: accept that (recommended), or check the
   session on every request?
5. **Where the access token lives in the browser.** Recommended: in memory only, never
   `localStorage`; on page load the dashboard calls `/auth/refresh`. A dashboard decision, recorded
   here so S4 never accepts a token from a cookie or URL.
6. **Decided (8 Dec 2026): as recommended. `__Secure-vf_rt`, `Path=/api/v1/auth`, `HttpOnly`,
   `Secure`, `SameSite=Strict`, host-only, `Max-Age` 14 days (the domain's
   `REFRESH_TOKEN_LIFETIME_DAYS`, so cookie and token cannot drift); refresh and logout refuse a
   request whose `Origin` is missing or not exactly `DASHBOARD_ORIGIN` with 403 `VF_FORBIDDEN`.**
   **Refresh cookie and CSRF.** Recommended: name `__Secure-vf_rt`, `Path=/api/v1/auth`,
   `HttpOnly`, `Secure`, `SameSite=Strict` (app. and api. are the same site), host-only, `Max-Age`
   14 days; `Origin` must equal `DASHBOARD_ORIGIN` on refresh and logout. OK?
7. **Decided (8 Dec 2026): 30-day absolute cap per family (`family_expires_at`, copied to every
   token of the family; a new token expires at the earlier of now + 14 days and the cap); no
   grace window, the dashboard runs one refresh at a time across tabs.** **Refresh lifetimes and races.** 14 days per token (doc) means a family lives forever if used
   every 13 days. Add an absolute cap per family (for example 30 days)? Two tabs refreshing at once
   trigger reuse detection and sign the user out. Recommended: no grace window (matches the doc),
   and the dashboard runs one refresh at a time across tabs. OK?
8. **Partly decided (8 Dec 2026): link + takeover as recommended (a verified password account
    keeps its password and gains Google; an unverified one is taken over). Also decided 8 Dec: a
    rejected code or ID token → `VF_OAUTH_STATE_INVALID`; Google's email not verified → new
    `VF_OAUTH_EMAIL_UNVERIFIED` (400); Google sign-in works on a password-locked account and clears
    the lock; a missing or invalid Google `name` falls back to the email's local part. Google timeout
    decided 8 Dec: 5 seconds per call (discovery, token exchange, JWKS), a constant in the
    adapter. Callback errors decided 9 Dec: a known refusal (`VF_OAUTH_STATE_INVALID`,
    `VF_OAUTH_EMAIL_UNVERIFIED`, `VF_VALIDATION_FAILED`, `VF_DEPENDENCY_UNAVAILABLE`) is a 302 to
    `{DASHBOARD_ORIGIN}/login?error=<code>` (the code only); any other error goes to the global
    filter (JSON 500, logged). The state cookie is cleared either way; `/google/start` keeps JSON 400.** **Google account linking and callback errors.** Recommended: match by Google `sub` first; else
   require `email_verified`. An existing **verified** account with that email is linked. An
   existing **unverified** password account is taken over (password removed, stamp changed, all
   refresh tokens revoked), because its password may belong to someone who registered the victim's
   email first. Alternative: never link automatically and return 409. Callback failures: JSON 400
   as api.md says, or a 302 to `/login?error=…` (better for a browser)? Timeout for calls to Google
   (recommended 5 s)?
9. **Decided (8 Dec 2026): sealed with AES-256-GCM, `SameSite=Lax`, `HttpOnly`, `Secure`, 10
   minutes, `Path=/api/v1/auth/google`, cleared on every callback.** **State cookie.** api.md says "signed". Recommended: sealed with AES-256-GCM (tamper-proof, and
   it also hides the PKCE verifier and nonce), `SameSite=Lax` (Strict would drop it on the
   redirect back from Google), `HttpOnly`, `Secure`, 10 minutes, `Path=/api/v1/auth/google`,
   cleared on every callback. OK, or HMAC-signed only?
10. **Decided (8 Dec 2026): max 128 characters (in `PlainPassword`), NFC before hashing and
    verifying (in `packages/crypto` `password.ts`, so no caller can skip it), OWASP m=19 MiB, t=2,
    p=1.** **Password rules and Argon2id cost.** Minimum 12 (doc). Maximum length (recommended 128
    characters)? Unicode normalisation (NFC) before hashing? Parameters: OWASP's m=19 MiB, t=2,
    p=1, or RFC 9106's m=64 MiB, t=3, p=4 (slower, more memory per login)?
11. **Partly decided (8 Dec 2026): lock for 15 minutes; a locked account gets a separate code,
    not `VF_INVALID_CREDENTIALS`. Settled 8 Dec at step 12: `VF_ACCOUNT_LOCKED`, HTTP 423, not
    retryable; returned whenever the account is locked, before any password check (checking
    the password during a lock would let guessing go on), so 5 failures reveal that an account
    exists, accepted given signup's 409. App-level rate limits still open.** **Lockout and rate limits.** Lockout after 5 (doc). For how long (recommended 15 minutes)?
    While locked, the same `VF_INVALID_CREDENTIALS` (recommended, no enumeration) or a separate
    code? Any app-level per-IP or per-email limit on login and signup now (api.md lists per-user
    limits as open), or the WAF only for v1?
12. **Decided (8 Dec 2026): signup signs the user in (201 with the access token in the body and
    the refresh cookie, as §3.6); the 409 `VF_CONFLICT` on a taken email stays, and its
    enumeration trade-off is accepted (§6).** **Signup response.** Does signup sign the user in (201 with access token and refresh cookie)?
    Flow F1 goes straight to Create workspace, so recommended yes. The documented 409 on an
    existing email confirms that an account exists, while forgot-password hides it. Keep the 409?
13. **Decided (8 Dec 2026): resend requires sign-in (`@AllowUnverified()`, §3.10); an already
    verified user with a valid unused token gets 200, the token is used and the first time is
    kept.** **Resend and verify.** Resend requires sign-in (recommended; otherwise its 409 also reveals
    accounts)? Verifying an already verified user with a valid unused token: 200 (recommended)?
14. **Decided (8 Dec 2026): §3.6 bodies confirmed as written (snake_case keys, timestamps ISO 8601
    UTC); public user ID = `usr_` + the UUID's 32 lowercase hex digits without dashes (lossless).**
    **Wire shapes and ID format.** The bodies live in Postman, not `docs/plan/`. Confirm §3.6 or
    export the Postman examples. Public user IDs: `usr_` + which form of the UUID (api.md shows
    `agt_0193a0c902d1`, which looks shortened)?
15. **Decided (8 Dec 2026): local key, as recommended.** `EMAIL_PAYLOAD_KEY` (32 bytes, config at
    step 34); `payload_enc` = 12-byte nonce || ciphertext+tag; plaintext JSON `{"verify_url": …}`;
    associated data = UTF-8 of `<row id>|<template>`. Envelope encryption replaces it on Day 4.
    **Email payload key.** `payload_enc` is meant to be envelope-encrypted per workspace, but account
    emails have no workspace and KMS arrives Day 4. Recommended: a local AES-256-GCM key from
    config (`EMAIL_PAYLOAD_KEY`), associated data = row id + template, replaced by envelope
    encryption on Day 4. OK?
16. **Partly decided (8 Dec 2026): Argon2 = `@node-rs/argon2`; `jose` 6.2.19 approved (pinned; 6.3.1 was
    younger than the 2-day `minimumReleaseAge`);
    `openid-client` 6.9.1 approved 8 Dec (pinned; needs `jose ^6.2.18`, met by 6.2.19, and
    `oauth4webapi`).** **New dependencies.** Approve §9: `jose`, `openid-client`, and which Argon2 option.
17. **Decided (8 Dec 2026): approved as proposed.** **`packages/crypto` scope now.** Random token, SHA-256, constant-time compare, Argon2id and
    AES-256-GCM only (HMAC and the KMS envelope wait for Day 4). OK?
18. **Decided (8 Dec 2026): tested now against a local fake issuer (discovery, JWKS, token
    endpoint, ID tokens signed with jose); no calls to Google.** **Google adapter testing.** E2E replaces the `GoogleIdentity` port. Is the `openid-client`
    adapter tested now against a small fake OIDC issuer (needs a JWKS and signed ID tokens), or
    deferred?
19. **Recording sign-ins.** No Kafka event covers sign-in, lockout or refresh reuse. Log only for
    now (recommended), or add event types (a proto change, a zone)?
20. **Forgot/reset password and `PATCH /me`.** Not in the timeline line for this task, but MVP pages
    (P31, P32). Which task builds them? This spec keeps `password_reset` in the schema and the
    `ActionToken` design so they fit.
21. **Size.** About 35 commits after the foundation's 18. Split into two PRs: (1) password, sessions
    and verify; (2) Google and roles?
