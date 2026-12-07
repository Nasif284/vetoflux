# Spec · s4-sign-in

Status: APPROVED 3 Dec 2026 for **Part A** (see §15) · Part B (Google) is a later task ·
Branch: `feat/s4-sign-in` · Planned: 3 Dec 2026
Source: `docs/plan/timeline.md` Week 1

> "Days 1–2: S4 (TypeScript, NestJS) sign-in: email and password, Google, email verification
> link, refresh-token rotation, roles" (timeline.md, Week 1)

**Goal:** a person can sign up and sign in to S4 with email and password or Google, confirm
their email with a one-time link, keep a session through rotating refresh tokens with reuse
detection, and every S4 route is denied by default unless it declares who may call it (public,
signed in, or a workspace role from the api.md Roles table).

**Out of scope:** forgot and reset password, TOTP, profile editing, workspaces, members and
invites, the email outbox worker (sending), clean-up jobs, the dashboard. See §2.

---

## 1. Scope

| In | From |
|---|---|
| `POST /auth/signup`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` | api.md "S4 Control Plane API · 1" |
| `GET /auth/google/start`, `GET /auth/google/callback` | same |
| `POST /auth/email/verify`, `POST /auth/email/resend` | same |
| `GET /me` (only if Q16 says yes) | same |
| Tables `users`, `user_external_logins`, `refresh_tokens`, `user_action_tokens` (purpose `email_verify` only used), `email_outbox` (enqueue only) | `db/s4-control-plane.md` |
| Role model and permission matrix; deny-by-default guards for every S4 route | api.md "Roles" |
| `packages/crypto` first functions (password hashing, random tokens, hashing, HMAC, and AES-GCM per Q5) | modules.md §10, CLAUDE.md |
| First S4 migration, RLS policies for the identity tables, DB logins (per Q15) | `db/s4-control-plane.md`, `db/conventions.txt` |

## 2. Non-goals (explicit)

- `POST /auth/password/forgot`, `POST /auth/password/reset` (not in the timeline line; Q23).
  The schema still allows them (`user_action_tokens.purpose` CHECK keeps `password_reset`).
- TOTP / `has_mfa` / `totp_secret_enc`: columns are created (schema matches the doc) but unused.
- `PATCH /me`, workspaces, memberships, invites endpoints (Day 3). Whether the `workspaces` and
  `memberships` tables land here is Q13.
- Sending email. This task only writes `email_outbox` rows in the same transaction as the token.
  The worker that sends them is Day 3 ("email outbox worker", timeline).
- Nightly clean-up (`refresh_tokens` delete 30 days after expiry/revoke, IP null after 90 days):
  needs pg-boss, which arrives with the Day 3 worker.
- Kafka: no events are produced by this task (no identity events exist in `db/events.txt`; Q18).
- `packages/auth` (service tokens). User access tokens are issued and checked only by S4 (Q1).
- SSO/SAML ("SSO/SAML comes later", modules.md §11).
- Dashboard pages P01, P02, P33 (Days 6–7).

## 3. Contracts touched

No gRPC methods, no `.proto`, no Kafka topics.

### 3.1 HTTP endpoints (quoted from api.md "S4 Control Plane API · 1"; paths relative to `/api/v1`)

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
| Get current user (Q16) | `GET /me` | 200 user + workspaces and roles | 401 `VF_TOKEN_EXPIRED` |

"Every row also returns the common errors from Conventions (401, 403, 400, 429, 500)."

Quoted rules that bind this task:
- "Refresh tokens rotate on every use. If an old refresh token is presented again, S4 treats it
  as stolen and revokes the whole family, which is why the Refresh error example is
  `VF_REFRESH_REUSED`." (api.md)
- "Reset and verification links carry a one-time token; only its hash is stored
  (`user_action_tokens`). Emails are queued in `email_outbox` and sent by a background worker in
  S4 … Unverified users can sign in but cannot create agent keys." (api.md)
- "Person → Control Plane | `Authorization: Bearer <access_token>` from Sign in; refresh token in
  an HTTP-only cookie, rotated on every use | Access token 15 minutes" (api.md Authentication)
- "Google | Both, S4 | Dashboard sign-in | OAuth 2.0 with PKCE" (hld.md)
- "No 'Keep me signed in' option: every session uses the rotating refresh cookie." (uiux.md)
- "Passwords need at least 12 characters (API Sign up)." (uiux.md)
- "`VF_UNAUTHENTICATED`, `VF_TOKEN_EXPIRED` | Anywhere | Silent refresh; if that fails, Sign in
  and return" (uiux.md)

Request and response bodies are not in the repo docs (they live in the Postman collections).
Proposed shapes are in §4.6 and need confirmation (Q16).

### 3.2 Roles (quoted from api.md "Roles")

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

"Every Control Plane endpoint checks the caller's workspace role." `memberships.role` CHECK in
(`owner`, `admin`, `approver`, `viewer`) (db doc). The "approval's group" part is S3's check, not
this task's.

### 3.3 Tables (quoted from `docs/plan/db/s4-control-plane.md`)

**`users`** (global): `id uuid PK`; `email citext NOT NULL, uq_users__email`; `email_verified_at
timestamptz` ("Null until verified"); `display_name text NOT NULL, 1–100 chars`; `password_hash
text` ("Null for Google-only accounts; Argon2id encoded string (algorithm, parameters, salt and
hash in one value)"); `security_stamp text NOT NULL` ("Changes on password reset; invalidates
sessions"); `has_mfa boolean NOT NULL DEFAULT false`; `totp_secret_enc bytea`;
`failed_login_count integer NOT NULL DEFAULT 0, ≥ 0` ("Lockout after 5"); `locked_until
timestamptz`; `last_login_at timestamptz`; `created_at, updated_at, version` standard.

**`user_external_logins`** (global): `id`; `user_id uuid NOT NULL, FK → users ON DELETE
CASCADE`; `provider text NOT NULL, CHECK in (google)`; `provider_user_id text NOT NULL` ("The
provider's stable ID"); `created_at`; `uq_user_external_logins__provider__provider_user_id`
("One Google account maps to one user").

**`refresh_tokens`** (global): `id`; `user_id NOT NULL FK → users ON DELETE CASCADE`;
`token_hash bytea NOT NULL, unique` ("SHA-256 of the token; the token itself is only in the
cookie"); `family_id uuid NOT NULL` ("All tokens from one sign-in share it"); `replaced_by_id uuid
FK → refresh_tokens` ("Set when rotated"); `expires_at timestamptz NOT NULL` ("14 days");
`revoked_at timestamptz`; `ip inet` ("Kept 90 days"); `user_agent text ≤ 500 chars`;
`created_at`. "Reuse detection: if a token that was already rotated is presented again, every
token in its `family_id` is revoked."

**`user_action_tokens`** (global, "append-only except `used_at`"): `id`; `user_id NOT NULL FK →
users ON DELETE CASCADE`; `purpose text NOT NULL CHECK in (password_reset, email_verify)`;
`token_hash bytea NOT NULL, unique` ("SHA-256 of the emailed token; the token is never stored");
`expires_at NOT NULL` ("30 minutes for reset, 24 hours for verify"); `used_at` ("Set once; a used
token is refused"); `requested_ip inet`; `created_at NOT NULL`; index `(user_id, purpose,
created_at)` ("Rate limit: 3 per hour per purpose"). "A new token of the same purpose marks older
unused ones as used."

**`email_outbox`**: `id`; `workspace_id uuid FK → workspaces` ("Null for account emails");
`to_email citext NOT NULL`; `template text NOT NULL CHECK in (invite, password_reset,
email_verify)`; `payload_enc bytea NOT NULL` ("Envelope-encrypted template data, including the
one-time link"); `status text NOT NULL default queued` (`queued`, `sent`, `failed`); `attempts,
last_error`; `provider_message_id`; `created_at, sent_at`; index `(status, created_at)`. "The row
is written in the same transaction as the invite or token, so an email is never lost or sent for
a rolled-back change."

Note: `email_outbox.workspace_id` is an FK to `workspaces`, which may not exist yet (Q13).

**Indexes** (db doc): `users` unique `email`; `user_external_logins` unique `(provider,
provider_user_id)`, `(user_id)`; `refresh_tokens` unique `token_hash`, `(family_id)`,
`(expires_at)`. Plus FK-column indexes ("Every foreign-key column not already covered above gets
its own index"): `refresh_tokens(user_id)`, `refresh_tokens(replaced_by_id)`,
`user_action_tokens` covered by `(user_id, purpose, created_at)`.

**RLS** (db doc): "`own_identity` | `users`, `user_external_logins`, `refresh_tokens` | `user_id`
(or `id`) `= current_setting('app.user_id')::uuid`; the sign-in lookup by email runs through a
single SECURITY DEFINER function". `user_action_tokens` and `email_outbox` are not listed (Q14).

### 3.4 Error codes (added to `packages/errors/catalog.yaml`)

From api.md, with the statuses it states: `VF_INVALID_CREDENTIALS` 401, `VF_OAUTH_STATE_INVALID`
400, `VF_REFRESH_REUSED` 401, `VF_TOKEN_INVALID` 400, `VF_ALREADY_VERIFIED` 409. Existing codes
reused: `VF_VALIDATION_FAILED`, `VF_UNAUTHENTICATED`, `VF_TOKEN_EXPIRED`, `VF_FORBIDDEN`,
`VF_NOT_FOUND`, `VF_CONFLICT`, `VF_RATE_LIMITED`, `VF_DEPENDENCY_UNAVAILABLE`. Codes the docs do
not name (500 internal error, Google email not verified) are Q17. `retryable` is left unset for
all new codes (api.md is silent), so they serialise as `false`.

## 4. Design

### 4.1 Where the code lives (proposal; Q1)

```
apps/control-plane/src/
  modules/identity/                 sign-up, sign-in, Google, verification, sessions, roles
    domain/  application/{use-cases,ports}/  interface/http/  infrastructure/
    identity.module.ts              binds port tokens → adapters
    index.ts                        the module's public surface: exported use cases only
  auth/                             [HRZ] cross-cutting guards every module's controllers use
    access-token.guard.ts  workspace-role.guard.ts  public.decorator.ts
    require-action.decorator.ts  current-user.decorator.ts  route-auth-check.ts
  shared/http/                      exception filter, request-id hook, origin check
  app.module.ts  main.ts
packages/crypto/                    [HRZ] new package
packages/testkit/                   new package: Postgres Testcontainer, fake Google OIDC
apps/control-plane/prisma/          schema.prisma, migrations/ [HRZ]
```

`src/auth/` calls identity only through `modules/identity/index.ts` (the depcruise rule
`no-cross-module-internals` already forbids reaching into another module's layers).

### 4.2 Domain (`modules/identity/domain/`, pure; imports only domain and `@vetoflux/errors`)

| File | Type | Invariants |
|---|---|---|
| `email.ts` | `Email` value object | Trimmed; 3–254 chars; exactly one `@`; no whitespace or control characters; rules in Q10. Equality is case-insensitive (matches `citext`). |
| `plain-password.ts` | `PlainPassword` value object | 12–128 characters (12 from api.md; 128 and normalisation in Q10). `toString`/`toJSON`/inspect return `[redacted]`, like `Secret` in `packages/config`. |
| `display-name.ts` | `DisplayName` | 1–100 characters after trim; no control characters. |
| `user.ts` | `User` entity (private constructor, factories `register`, `registerFromGoogle`, `restore`) | `passwordHash` may be null only if the user has an external login. `failedLoginCount ≥ 0`. Methods: `isLocked(now)`, `recordFailedLogin(now, policy)` (5th failure sets `lockedUntil = now + lockout`, Q9), `recordSuccessfulLogin(now)` (resets count and lock, sets `lastLoginAt`), `markEmailVerified(now)` (idempotent refusal: already verified → `VF_ALREADY_VERIFIED`). |
| `refresh-token.ts` | `RefreshTokenRecord` + pure `decideRefresh(record, now)` | Returns exactly one of `rotate`, `reused` (record has `replacedById`), `revoked`, `expired`, `unknown` (no record). `reused` wins over `expired` and `revoked` (a rotated token is evidence of theft whatever its age; Q7). |
| `session-policy.ts` | constants | Access token 15 minutes (api.md); refresh 14 days (db doc); sliding or absolute per Q7. |
| `action-token.ts` | `ActionToken` | Purpose `email_verify` (24 h, db doc). `checkUsable(now)` → `ok` / `used` / `expired`. Each maps to `VF_TOKEN_INVALID` at the edge (one code, so the API does not tell an attacker which case). |
| `role.ts` | `Role` (`owner`/`admin`/`approver`/`viewer`), `WorkspaceAction` (one member per api.md Roles row), `isAllowed(role, action)` | The matrix is a frozen literal copied row by row from §3.2. Unknown role string → not allowed (fail closed). |
| `google-identity.ts` | `VerifiedGoogleIdentity {sub, email, emailVerified, name}` + pure `resolveGoogleSignIn(identity, userByLink, userByEmail)` | Returns `signIn(user)`, `link(user)`, `create`, or `refuse(reason)`. The branch rules are Q11; until answered the function refuses every case except an existing link. |
| `return-path.ts` | `ReturnPath` value object | Must start with a single `/`; not `//` or `/\`; no scheme, no backslash, no control characters, ≤ 512 chars; decoded once and re-checked. Anything else → `VF_VALIDATION_FAILED` (api.md "bad return path"). Default `/`. |

### 4.3 Use cases (`modules/identity/application/use-cases/`, one per file, one `execute`)

| Use case | One line |
|---|---|
| `sign-up.ts` | Validate input, refuse a taken email (`VF_CONFLICT`), hash the password, insert the user, create an `email_verify` token and its `email_outbox` row in one transaction; then sign in or not per Q10. |
| `sign-in-with-password.ts` | Look up by email; unknown user, Google-only user, locked user and wrong password all cost one Argon2id verify and return the same `VF_INVALID_CREDENTIALS`; on success reset the counter, rehash if parameters changed, and start a session. |
| `start-session.ts` (application service, not an endpoint) | New `family_id`, new random refresh token, store its SHA-256, issue a 15-minute access token. Shared by password, sign-up and Google. |
| `refresh-session.ts` | In one transaction lock the token row, run `decideRefresh`; `rotate` → insert the successor and set `replaced_by_id`; `reused` → revoke the whole family and fail with `VF_REFRESH_REUSED`; anything else → `VF_UNAUTHENTICATED`. |
| `sign-out.ts` | Revoke every unrevoked token in the presented token's family; idempotent; always clears the cookie. |
| `verify-email.ts` | Hash the token, find it, `checkUsable`, set `used_at` and `users.email_verified_at` in one transaction. |
| `resend-verification-email.ts` | Signed-in user only (Q12): refuse if verified (`VF_ALREADY_VERIFIED`), refuse past 3 per hour (`VF_RATE_LIMITED`), mark older unused tokens used, create a new token and outbox row. |
| `start-google-sign-in.ts` | Validate `return_to`, ask the OIDC port for an authorization URL with PKCE (S256), `state` and `nonce`; return them for the state cookie. |
| `complete-google-sign-in.ts` | Compare `state` (constant time) with the cookie, exchange the code (PKCE verifier, nonce checked by the port), run `resolveGoogleSignIn`, create or link in one transaction, start a session, return the `ReturnPath`. |
| `authenticate-access-token.ts` | Verify the access token (algorithm pinned, `iss`, `aud`, `exp`, `typ`); return the user ID or `VF_UNAUTHENTICATED` / `VF_TOKEN_EXPIRED`. |
| `authorize-workspace-action.ts` | Read the caller's role in `{ws}` through `MembershipReader`; `isAllowed` or fail (`VF_FORBIDDEN` or `VF_NOT_FOUND`, Q13). No membership → never allowed. |
| `get-current-user.ts` (Q16) | Return the user and their memberships. |

Errors: use cases throw domain/application errors carrying an `ErrorCode`; the HTTP filter adds
`request_id` (Q17: `VetofluxError` requires `requestId` today).

### 4.4 Ports (`modules/identity/application/ports/`) and the adapters that implement them

| Port | Needed by | Adapter (`infrastructure/`) |
|---|---|---|
| `IdentityUnitOfWork` (`run(userId \| null, work)`: one DB transaction with `app.user_id` set; gives the stores below) | every writing use case | `prisma/prisma-identity-unit-of-work.ts` |
| `UserStore` (`findForLogin(email)`, `findById`, `findByExternalLogin(provider, sub)`, `insert`, `update` with `version`, `insertExternalLogin`) | sign-up, sign-in, Google, verify | `prisma/prisma-user-store.ts` |
| `RefreshTokenStore` (`findByHashForUpdate`, `insert`, `markReplaced`, `revokeFamily`) | session use cases | `prisma/prisma-refresh-token-store.ts` |
| `ActionTokenStore` (`insert`, `invalidateOpen(userId, purpose, now)`, `findByHash`, `markUsed`, `countSince(userId, purpose, since)`) | sign-up, verify, resend | `prisma/prisma-action-token-store.ts` |
| `EmailOutbox` (`enqueue(template, toEmail, payload)`; encrypts the payload) | sign-up, resend | `prisma/prisma-email-outbox.ts` + `@vetoflux/crypto` (Q5) |
| `PasswordHasher` (`hash`, `verify`, `verifyAgainstDummy`, `needsRehash`) | sign-up, sign-in | `crypto/argon2-password-hasher.ts` over `@vetoflux/crypto` |
| `SecureTokenFactory` (`create()` → `{ token, hash }`; `hash(token)`) | sessions, action tokens | `crypto/random-token-factory.ts` over `@vetoflux/crypto` |
| `AccessTokenIssuer` / `AccessTokenVerifier` | sessions, authenticate | `jwt/jose-access-tokens.ts` |
| `GoogleOidc` (`authorizationUrl({state, nonce, codeChallenge})`, `exchange(callbackUrl, expected)` → `VerifiedGoogleIdentity`) | Google use cases | `google/openid-client-google.ts` |
| `MembershipReader` (`findRole(userId, workspaceId)`) | authorize | `prisma/prisma-membership-reader.ts` (now or Day 3, Q13) |
| `Clock`, `IdGenerator` (UUIDv7, Q19) | all | `system/system-clock.ts`, `system/uuidv7-id-generator.ts` |
| `SecurityEventLog` (`signInFailed`, `accountLocked`, `refreshReuseDetected`, …; IDs only, never email or tokens) | sign-in, refresh | `logging/pino-security-event-log.ts` (Q18) |

Fakes for every port go in `modules/identity/test/fakes/`.

### 4.5 `packages/crypto` (new, [HRZ]; scope per Q4/Q5)

Only thin, named wrappers over Node `crypto` and one approved Argon2id implementation. No
algorithm code of our own.
- `hashPassword(plain, params)` → PHC-encoded Argon2id string; `verifyPassword(encoded, plain)`;
  `passwordNeedsRehash(encoded, params)`. Parameters from Q4.
- `randomToken(bytes = 32)` → base64url string (256 bits).
- `sha256(data)` → `Uint8Array` (for `token_hash`).
- `hmacSha256(key, data)` and `verifyHmacSha256(key, data, mac)` (constant time, length checked
  first) for the Google state cookie (Q11).
- `constantTimeEqual(a, b)` (length check, then `crypto.timingSafeEqual`).
- If Q5 = now: `sealWithAad(key, plaintext, aad)` / `openWithAad(key, sealed, aad)`,
  AES-256-GCM, 12-byte random nonce, 16-byte tag; a `KeyProvider` interface with a local-key
  implementation ("a local key stands in for KMS", timeline Day 4). AAD for the outbox payload:
  `"vf_control/email_outbox/" + id`, so a payload copied to another row does not decrypt.
- Shared test vectors (modules.md §10): RFC 9106 Argon2id vector, NIST SHA-256 and HMAC vectors,
  a GCM vector.

### 4.6 Interface (`modules/identity/interface/http/`)

- `auth.controller.ts` (signup, login, refresh, logout, email/verify, email/resend),
  `google-auth.controller.ts`, `me.controller.ts` (Q16), `dto/*.dto.ts`, `identity.presenter.ts`
  (adds `usr_` prefix: "IDs carry a readable prefix in the public API", api.md), `auth-cookies.ts`.
- Validation: DTO + class-validator with a global `ValidationPipe({ whitelist: true,
  forbidNonWhitelisted: true, transform: true })` per `.claude/rules/typescript.md` (Q3). Unknown
  fields → 400 `VF_VALIDATION_FAILED`.
- Proposed bodies (Q16):
  - signup in: `{ email, password, display_name }`; out 201: `{ user }` (+ access token if Q10
    says sign in).
  - login in: `{ email, password }`; out 200: `{ access_token, token_type: "Bearer",
    expires_in: 900, user }`.
  - refresh out 200: `{ access_token, token_type, expires_in }`. No body in.
  - verify in: `{ token }`; out 200: `{ email_verified_at }`.
- Refresh cookie (Q8): name `vf_refresh`, `HttpOnly; Secure; SameSite=Strict;
  Path=/api/v1/auth; Max-Age=1209600`, host-only (no `Domain`). The value is the raw token; it
  never appears in a body or a log.
- Every auth response carries `Cache-Control: no-store` and `Pragma: no-cache`.
- Cookie-using routes (`refresh`, `logout`, `login`, `signup`) check `Origin` against
  `DASHBOARD_ORIGIN` and require `Content-Type: application/json` (CSRF defence, Q8).
- Google: `start` sets `vf_oauth` cookie: `HttpOnly; Secure; SameSite=Lax;
  Path=/api/v1/auth/google; Max-Age=600` holding `{state, nonce, code_verifier, return_to,
  issued_at}` with an HMAC (Q11). It must be `Lax`: the callback is a top-level navigation from
  accounts.google.com, and a `Strict` cookie would not be sent. `callback` clears it on every
  outcome, sets `vf_refresh`, and 302s to `DASHBOARD_ORIGIN + return_to`. Tokens never go in the
  redirect URL; the app gets its access token by calling `POST /auth/refresh`.
- Error mapping: one global exception filter in `src/shared/http/` turns domain errors into the
  api.md error shape; unknown errors become 500 with a generic message and are logged with the
  cause (Q17 for the code).

### 4.7 `src/auth/` guards [HRZ]

- `AccessTokenGuard` is global (APP_GUARD). Every route needs a valid access token unless it has
  `@Public()`. Reads only `Authorization: Bearer`; never the cookie.
- `@RequireAction(action)` + `WorkspaceRoleGuard`: for routes with a `:ws` parameter, parses the
  `ws_` ID, calls `AuthorizeWorkspaceAction`, and puts `{ userId, workspaceId, role }` on the
  request for the controller.
- `route-auth-check.ts` runs at startup: every registered route must have exactly one of
  `@Public()`, `@SignedIn()` (no workspace) or `@RequireAction(...)`; a route with `:ws` must have
  `@RequireAction`. A route with none stops the app from starting. This makes a forgotten guard a
  boot failure instead of an open endpoint.
- The role is read per request, not put in the JWT, so a role change applies at once (Q13 for
  caching).

### 4.8 Infrastructure and database

- Prisma schema with `@@map`/`@map` to the snake_case names and constraint names from
  `db/conventions.txt` (`uq_users__email`, `ck_…`, `fk_…`, `ix_…`). Hand-written SQL in the
  migration for: `CREATE EXTENSION citext`, CHECK constraints, RLS, SECURITY DEFINER functions,
  grants.
- RLS: `ENABLE` and `FORCE ROW LEVEL SECURITY` on every identity table; policy `own_identity` as
  quoted in §3.3. A query without `app.user_id` set sees no rows.
- Lookups before the user is known (Q14): SECURITY DEFINER functions owned by the migrator,
  `SET search_path = pg_catalog, public`, `EXECUTE` granted only to `s4_app`, each returning only
  the columns its use case needs:
  `auth_find_user_for_login(email citext)`, `auth_find_refresh_token(hash bytea)`,
  `auth_find_external_login(provider text, provider_user_id text)`,
  `auth_find_action_token(hash bytea, purpose text)`.
  After a lookup the adapter sets `app.user_id` to the found user and continues under RLS.
- `withUser(userId, tx => …)` helper runs `SELECT set_config('app.user_id', $1, true)` as the
  first statement of the interactive transaction (the identity counterpart of `withWorkspace`
  in `.claude/rules/typescript.md`). Raw SQL only through `$queryRaw` tagged templates.
- Refresh rotation uses `SELECT … FOR UPDATE` on the token row inside the transaction, so two
  concurrent refreshes with one token cannot both rotate.
- Logins (Q15): `s4_migrator` owns the tables; `s4_app` gets SELECT/INSERT/UPDATE on the identity
  tables, no DELETE except where clean-up needs it later, no BYPASSRLS.

### 4.9 Wiring (`apps/control-plane/src/main.ts`, `app.module.ts`)

- Config via `loadConfig(schema, process.env)`: `PORT` (int), `LOG_LEVEL` (enum),
  `DATABASE_URL` (secret: it holds a password), `DASHBOARD_ORIGIN` (url), `API_PUBLIC_URL` (url),
  `JWT_SIGNING_KEY` (secret), `OAUTH_STATE_KEY` (secret), `EMAIL_PAYLOAD_KEY` (secret, Q5),
  `GOOGLE_CLIENT_ID` (string), `GOOGLE_CLIENT_SECRET` (secret), `GOOGLE_REDIRECT_URI` (url),
  `TRUST_PROXY_HOPS` (int, Q22; replaced by `TRUST_PROXY` in step 25, see §15). Key secrets are checked for minimum length (32 bytes decoded) at
  startup.
- Logger: `createLogger({ service: "control-plane", extraRedactPaths })` with extra paths
  `res.headers["set-cookie"]`, `access_token`, `refresh_token`, `id_token`, `code`,
  `code_verifier`, `state`, `nonce`, `email`, `*.email`, `display_name`. The Fastify request
  serializer logs the route path **without the query string** (the Google callback URL carries
  `code` and `state`; the verify link token must never be in a URL S4 logs).
- Fastify: `bodyLimit` 16 KB for the identity routes; `trustProxy` from config; CORS allow-list =
  `DASHBOARD_ORIGIN` only, `credentials: true`.
- Request ID: S4 generates a UUIDv7 per request; a client-sent value is not trusted.

## 5. Step list (one commit each)

Commit message format: `<area>: <what> (spec: s4-sign-in)`.
**[HRZ]** = human-review zone. **[DEP]** = adds dependencies; nothing is installed until §8 is
approved. **(Qn)** = needs that answer before the step starts.

1. **control-plane: NestJS toolchain proof** [DEP] [HRZ: package.json] (Q2, Q3). S4
   `package.json` deps, tsconfig changes for decorators, build and Vitest set-up, and one test
   that compiles a tiny Nest module with an `@Inject(TOKEN)` provider and calls a route through
   Fastify `inject`. No real routes.
2. **errors: auth error codes** (Q17). Add the §3.4 codes (and any Q17 adds) to `catalog.yaml`;
   catalog tests for their statuses.
3. **crypto: package with password hashing** [HRZ] [DEP per Q4]. `packages/crypto` skeleton,
   `hashPassword`/`verifyPassword`/`passwordNeedsRehash`, RFC 9106 vector, coverage 85%.
4. **crypto: random tokens, SHA-256, HMAC, constant-time compare** [HRZ]. With NIST vectors.
5. **crypto: AES-256-GCM with associated data and a local key** [HRZ] (Q5; skipped if Q5 defers).
6. **identity: value objects** (Q10). `Email`, `PlainPassword`, `DisplayName`, `ReturnPath`,
   domain errors; tests first.
7. **identity: User entity and lockout** (Q9). Tests first.
8. **identity: refresh-token decision and action tokens** (Q7). `decideRefresh`, `ActionToken`.
9. **identity: roles matrix** (Q13). `Role`, `WorkspaceAction`, `isAllowed`; a table test that
   checks all 32 cells against §3.2.
10. **identity: Google sign-in resolution** (Q11). `resolveGoogleSignIn`, tests for every branch.
11. **identity: ports and fakes**. All §4.4 ports and in-memory fakes in `test/fakes/`.
12. **identity: sign-up and password sign-in use cases** (Q10). With `start-session`. Tests first.
13. **identity: refresh and sign-out use cases**. Tests first, including the concurrent-refresh
    case against the fake store.
14. **identity: verify and resend email use cases** (Q12).
15. **identity: Google start and complete use cases** (Q11).
16. **identity: authenticate and authorize use cases** (Q13).
17. **testkit: Postgres Testcontainer and fake Google OIDC** [DEP] (Q20). Fake OIDC is written
    with `jose`, serving discovery, JWKS and a token endpoint on a random local port.
18. **db: first S4 migration, identity tables and RLS** [HRZ: migrations] [DEP: prisma] (Q13,
    Q14, Q15). Prisma schema, generated SQL plus hand-written RLS, functions and grants.
19. **identity: Prisma unit of work and stores** (Q14). Integration tests on Testcontainers,
    including the RLS tests in §11.
20. **identity: crypto, JWT and system adapters** [DEP: jose, uuid per Q19] (Q6).
21. **identity: Google OIDC adapter** [DEP: openid-client]. Tested against the testkit fake.
22. **identity: auth HTTP controller** (Q8, Q16). DTOs, cookies, origin check, presenter, error
    filter; tests through Fastify `inject` with fakes.
23. **identity: Google HTTP controller** (Q11). State cookie handling.
24. **auth: deny-by-default guards** [HRZ: `apps/control-plane/src/auth`]. Global access-token
    guard, role guard, decorators, startup route check.
25. **control-plane: wiring and end-to-end test**. `app.module.ts`, `identity.module.ts`,
    `main.ts`, config schema, logger, CORS, trust proxy; one e2e test on Testcontainers: sign up
    → verify → sign in → refresh → replay the old cookie → family revoked.
26. Not a commit: `/review`, then `/ship-check`, then open the PR.

## 6. Verification per step

| Step | Must pass | Negative check (must FAIL, then revert, never committed) |
|---|---|---|
| 1 | `pnpm turbo run typecheck lint test --filter=@vetoflux/control-plane`; `pnpm depcruise` | Removing `@Inject(TOKEN)` makes the test fail (proves no hidden reliance on decorator metadata) |
| 2 | `pnpm turbo run generate typecheck lint test --filter=@vetoflux/errors` | — |
| 3–5 | `pnpm turbo run typecheck lint test --filter=@vetoflux/crypto`, coverage ≥ 85% | Changing one byte of a test vector fails the test |
| 6–16 | `pnpm turbo run typecheck lint test --filter=@vetoflux/control-plane`; `pnpm depcruise` | A domain file importing `@nestjs/common` fails depcruise `domain-is-pure`; a use case importing `@prisma/client` fails `application-no-frameworks` |
| 17–21 | Same, plus integration tests (Docker running) | Running a store query without `withUser` returns zero rows (RLS proof) |
| 22–24 | Same | A controller route with no auth decorator makes app start-up throw |
| 25 | Same, plus the e2e test; `pnpm turbo run typecheck lint test --filter=...[origin/main]` | — |

Final gate: every check above, `pnpm depcruise`, `gitleaks detect --no-banner`,
`semgrep --config auto --error` on changed files.

## 7. Human-review zones touched

| Step | Zone | Why |
|---|---|---|
| 1 | `package.json` (CLAUDE.md, CODEOWNERS) | New framework dependencies |
| 3–5 | `packages/crypto` | Password hashing, tokens, HMAC, AES-GCM |
| 17 | `package.json` of testkit | New test dependencies |
| 18 | `migrations/` | Tables, RLS, SECURITY DEFINER functions, grants |
| 24 | `apps/control-plane/src/auth` | Deny-by-default guards |
| 6–16, 19–23, 25 | `modules/identity/` (recommended, Q1) | All sign-in logic lives here, outside the listed zone path |

## 8. New dependencies (each needs approval)

Maintenance status as known at planning time; check npm release dates and the
`minimumReleaseAge` rule before approving.

| Dependency | Where | Why | Maintenance |
|---|---|---|---|
| `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-fastify` | S4 | NestJS on Fastify (modules.md, CLAUDE.md) | NestJS org; active |
| `reflect-metadata`, `rxjs` | S4 | Required peers of NestJS | reflect-metadata: stable, rare releases; rxjs: active |
| `@nestjs/testing` | S4 dev | Test modules | NestJS org; active |
| `@fastify/cookie`, `@fastify/cors` | S4 | Refresh and state cookies; CORS for the dashboard origin | Fastify org; active |
| `class-validator`, `class-transformer` | S4 | DTO validation (`.claude/rules/typescript.md`, service-layouts) | class-validator: maintained, slow cadence; **class-transformer: very few releases in years** (Q3) |
| `prisma` (dev), `@prisma/client`, and the Postgres driver adapter (`@prisma/adapter-pg` + `pg`) if the Prisma major needs it | S4 | ORM and migrations (db conventions) | Prisma: active |
| `jose` | S4 | Access-token JWTs (db doc: "signed with `jose`") | panva; active, no dependencies |
| `openid-client` | S4 | Google OIDC with PKCE (db doc: "through `openid-client`") | panva; active, depends on `jose` and `oauth4webapi` |
| Argon2id: `argon2` **or** `@node-rs/argon2` **or** none (Node 24 `crypto.argon2`) | `packages/crypto` | Password hashing (Q4) | `argon2`: active, native, needs an install-script allow in `allowBuilds`; `@node-rs/argon2`: prebuilt per platform, slower release cadence; Node 24: no dependency but an engines bump |
| `uuid` (or none, Q19) | S4 | UUIDv7 IDs made in application code (db conventions) | Active, no dependencies |
| Decorator build support if Q2 needs it (`@swc/core`, `unplugin-swc`) | S4 dev | Vitest/esbuild/oxc may not emit legacy decorators | SWC: active; unplugin-swc: small, active |
| `testcontainers`, `@testcontainers/postgresql` | `packages/testkit` dev | Integration tests (`.claude/rules/typescript.md`) | Active |
| `@nestjs/swagger` (only if Q24 = now) | S4 | OpenAPI for the generated dashboard client | NestJS org; active |

## 9. Threat notes

| What an attacker or a buggy client could do | Defence |
|---|---|
| Guess passwords online | Lockout after 5 failures (db doc) with a time limit (Q9); per-IP rate limit (Q9); WAF rate rules in production (hld.md) |
| Lock a victim out on purpose (lockout as DoS) | Time-limited lock, not permanent; Google sign-in still works; lock state not revealed in the response (Q9) |
| Learn which emails have accounts from login responses or timing | One `VF_INVALID_CREDENTIALS` for unknown, Google-only, locked and wrong-password cases; unknown users still pay one Argon2id verify against a dummy hash. Sign-up's 409 does reveal existence (api.md decision, Q10) |
| Steal a refresh token (XSS, malware, logs) and use it | HttpOnly cookie, never in JS or bodies; rotation on every use; reuse of a rotated token revokes the whole family (api.md); SHA-256 only in the DB; cookie and token keys redacted in logs |
| Race two refreshes to fork a session | Row lock (`FOR UPDATE`) in one transaction; the second sees `replaced_by_id` and triggers family revoke |
| CSRF on `refresh`/`logout`/`login` (cookie sent automatically) | `SameSite=Strict`, `Origin` allow-list check, JSON content type only (forces a CORS preflight), CORS allows only `DASHBOARD_ORIGIN` |
| Login CSRF (victim signed into the attacker's account) | Same `Origin` check on `login` and `signup`; Google `state` bound to the browser by the cookie |
| Forge or swap an access token (`alg: none`, HS/RS confusion, a token from another issuer) | Algorithm pinned on verify, `iss`, `aud`, `exp`, `typ` checked; key from config secret ≥ 32 bytes (Q6) |
| OAuth code injection or CSRF on the Google callback | PKCE S256, `state` compared in constant time with the HMAC'd cookie, `nonce` checked in the ID token, cookie single-use and 10-minute life, `iss`/`aud`/`exp` checked by `openid-client` |
| Open redirect through `return_to` | `ReturnPath` allows only same-app relative paths; the redirect host is always `DASHBOARD_ORIGIN` from config |
| Account pre-hijack: attacker signs up with the victim's email, victim later uses Google and gets linked to an account the attacker holds a password for | Linking rules in Q11; recommended: never link to an unverified local account without removing its password and revoking its sessions |
| Google account with an unverified email takes over a Vetoflux account | Link or create only when Google says `email_verified: true` (Q11); link by `sub`, never by email alone after the first link |
| Brute-force or replay of a verification link | 256-bit random token, SHA-256 at rest, 24 h expiry, single use (`used_at`), new token voids older ones (db doc) |
| Verification token leaks through logs, Referer or caches | Token sent in a POST body, not a query string to S4; request serializer drops query strings; `Cache-Control: no-store`; the dashboard should strip it from its URL and set `Referrer-Policy: no-referrer` (note for Days 6–7) |
| Flood a user's inbox with verification mails | Resend needs a signed-in user and is capped at 3 per hour (db doc index) |
| Read or change another user's identity rows through a bug in a query | RLS `own_identity` with `FORCE`; only narrow SECURITY DEFINER lookups bypass it, each returns fixed columns; `s4_app` is not the table owner and has no BYPASSRLS |
| SQL injection | Prisma queries and `$queryRaw` tagged templates only; no `$queryRawUnsafe` (semgrep in `/ship-check`) |
| A new S4 endpoint ships without auth | Global guard denies by default; startup check refuses routes with no auth decorator |
| Privilege escalation through role checks | Role read from `memberships` per request; matrix is a frozen literal tested cell by cell; unknown role → denied |
| Spoofed client IP (`X-Forwarded-For`) to dodge IP rate limits or poison `refresh_tokens.ip` | `trustProxy` set to the exact hop count from config (Q22), never `true` |
| Oversized bodies or very long passwords used to burn CPU | 16 KB body limit; password max length (Q10); Argon2id parameters fixed in code |
| Secrets or PII in logs (passwords, tokens, emails, OAuth `code`) | Redacting logger with the extra paths in §4.9; query strings not logged; security events log user IDs only |
| Email payload (with the one-time link) readable in the DB | `payload_enc` encrypted with AES-256-GCM and row-bound AAD (Q5); the Day 3 worker clears it after sending (db doc) |
| Supply-chain attack through new auth dependencies | Every dependency approved (§8); `minimumReleaseAge`, `trustPolicy`, frozen lockfile (existing) |

## 10. Failure behaviour (fail closed)

| Situation | Behaviour |
|---|---|
| Missing or bad config (key too short, bad URL) | `loadConfig` throws; S4 exits before listening |
| Postgres down or a query times out | 503 `VF_DEPENDENCY_UNAVAILABLE`; no token issued, no cookie set; a refresh never "succeeds" without a stored successor |
| Transaction fails half-way (e.g. outbox insert fails during sign-up) | Whole transaction rolls back: no user without a verification token, no token without an email row |
| Argon2id hashing throws | 500; the attempt is not counted as a success; no session |
| Google discovery, token endpoint or JWKS unreachable or slow | Google routes return 503 `VF_DEPENDENCY_UNAVAILABLE` (or redirect with that code, Q11); password sign-in keeps working; outbound timeout set (proposal 5 s) |
| ID token invalid (signature, `iss`, `aud`, `nonce`, expiry) or `state` mismatch | `VF_OAUTH_STATE_INVALID`; no account created or linked |
| Access token missing, malformed, wrong algorithm, expired | 401 `VF_UNAUTHENTICATED` or `VF_TOKEN_EXPIRED`; the route never runs |
| Membership lookup fails | 503, never "allowed" |
| Unknown role string in the DB | Treated as no permission (denied) and logged |
| Malformed body, unknown fields, oversized body | 400 `VF_VALIDATION_FAILED` / 413, before any use case runs |
| Clock skew between pods | Only S4 issues and checks tokens; `exp` checked with a small tolerance (Q6) |

## 11. Test list (unhappy paths first)

### `packages/crypto`
1. `verifyPassword returns false for a wrong password`
2. `verifyPassword returns false (does not throw) for a malformed or non-argon2id encoded hash`
3. `verifyPassword rejects an encoded hash that uses argon2i or argon2d`
4. `hashPassword uses a new random salt each time`
5. `passwordNeedsRehash is true when stored parameters are weaker than current`
6. `argon2id matches the RFC 9106 test vector`
7. `constantTimeEqual returns false for different lengths without throwing`
8. `verifyHmacSha256 rejects a tampered message, a tampered MAC and a truncated MAC`
9. `randomToken returns 32 bytes of base64url and never repeats in 10k draws`
10. `sha256 and hmacSha256 match NIST vectors`
11. (Q5) `openWithAad fails when the associated data differs`, `… when one ciphertext byte or the tag changes`, `sealWithAad never reuses a nonce across 10k calls`

### Identity domain
1. `Email rejects empty, missing @, two @, whitespace, control characters, over 254 chars`
2. `PlainPassword rejects 11 characters and accepts 12`; `rejects over the maximum`
3. `PlainPassword renders as [redacted] in String, JSON and inspect`
4. `ReturnPath rejects //evil.com, /\\evil.com, https://evil.com, javascript:, encoded //, control characters, over 512 chars`
5. `User.recordFailedLogin locks on the 5th failure until now + lockout`
6. `User.isLocked is false once lockedUntil has passed`
7. `User.recordSuccessfulLogin resets the counter and the lock`
8. `User.markEmailVerified refuses an already verified user`
9. `decideRefresh returns reused for a rotated token even when it is also expired or revoked`
10. `decideRefresh returns expired at exactly expires_at`
11. `decideRefresh returns unknown for no record`
12. `ActionToken.checkUsable refuses used, expired, and accepts just before expiry`
13. `isAllowed matches every cell of the api.md Roles table` (32 cases)
14. `isAllowed denies an unknown role`
15. `viewer may start integrity checks; approver may not` (the two easy-to-miss cells)
16. `only owner may archive the workspace`
17. `resolveGoogleSignIn refuses when Google email is not verified`
18. `resolveGoogleSignIn signs in by existing link even if the Google email changed`
19. `resolveGoogleSignIn` branch tests for verified / unverified local accounts per Q11

### Use cases (with fakes)
1. `sign-in returns VF_INVALID_CREDENTIALS for an unknown email and still runs one password verify`
2. `sign-in returns the same error for a Google-only user, a locked user, and a wrong password`
3. `sign-in does not reveal lock state in the error`
4. `sign-in locks the account after 5 failures and refuses the correct password while locked`
5. `sign-in rehashes the password when parameters changed`
6. `sign-up refuses a taken email with VF_CONFLICT (case-insensitive)`
7. `sign-up writes the user, verify token and outbox row together, or none of them when the outbox fails`
8. `sign-up stores only the token hash, and the outbox payload is encrypted`
9. `refresh with a rotated token revokes every token in the family and returns VF_REFRESH_REUSED`
10. `refresh with a revoked token returns VF_UNAUTHENTICATED and issues nothing`
11. `refresh with an expired token returns 401 and issues nothing`
12. `two concurrent refreshes with one token: at most one succeeds, the family is revoked`
13. `refresh rotates: the old token gets replaced_by_id, the new one shares family_id`
14. `sign-out revokes the whole family and is idempotent`
15. `verify-email refuses an unknown, used or expired token with VF_TOKEN_INVALID`
16. `verify-email marks the token used and sets email_verified_at in one transaction`
17. `resend refuses a verified user with VF_ALREADY_VERIFIED`
18. `resend refuses the 4th request within an hour with VF_RATE_LIMITED`
19. `resend marks older unused tokens as used`
20. `complete-google refuses a state that differs from the cookie`
21. `complete-google refuses a missing or expired state cookie`
22. `complete-google does not create or link when the ID token check fails`
23. `complete-google creates a verified user and an external login for a new Google account` (Q11)
24. `authenticate refuses alg none, a wrong algorithm, wrong iss, wrong aud, wrong typ, expired, and a token signed with another key`
25. `authorize denies a non-member` (403 or 404 per Q13)
26. `authorize denies approver on agent management and allows admin`

### Infrastructure (Testcontainers)
1. `s4_app reads no users rows when app.user_id is not set`
2. `s4_app cannot read or update another user's users, refresh_tokens or external logins`
3. `s4_app cannot call SET ROLE or bypass RLS`; `s4_app is not the owner of any table`
4. `auth_find_user_for_login returns only the listed columns`
5. `refresh_tokens.token_hash is unique; users.email is unique case-insensitively`
6. `concurrent refreshes against Postgres: one wins, the other sees replaced_by_id`
7. `an outbox insert failure rolls back the user insert`
8. `email_outbox.payload_enc does not contain the token in plain bytes`
9. `the Google adapter rejects an ID token with a bad signature, wrong aud, wrong nonce, expired` (testkit fake)
10. `the Google adapter times out and reports the dependency as unavailable`

### HTTP (Fastify inject)
1. `POST /auth/refresh without Origin or with a foreign Origin is refused`
2. `POST /auth/login with a form content type is refused`
3. `unknown body fields return 400 VF_VALIDATION_FAILED`
4. `a body over 16 KB returns 413`
5. `every auth response has Cache-Control: no-store`
6. `the refresh cookie is HttpOnly, Secure, SameSite=Strict, Path=/api/v1/auth, host-only`
7. `the refresh token never appears in a response body`
8. `GET /auth/google/start with return_to=//evil.com returns 400`
9. `the OAuth state cookie is SameSite=Lax, 10 minutes, and cleared after the callback`
10. `the callback redirects only to DASHBOARD_ORIGIN and puts no token in the URL`
11. `log lines for the callback contain no code, state or query string`
12. `log lines for login contain no email or password`
13. `errors have exactly code, message, rule_id, request_id, retryable`; `a 500 hides the cause`

### Guards
1. `a route with no auth decorator makes app start-up throw`
2. `a :ws route with @SignedIn but no @RequireAction makes start-up throw`
3. `a protected route without Authorization returns 401 and the handler never runs`
4. `the access-token guard ignores the refresh cookie`
5. `@Public routes work without a token`

### End-to-end (step 25)
1. `sign up → verify → sign in → refresh → replay the first refresh cookie → 401 VF_REFRESH_REUSED → the newest cookie is also refused`

## 12. Notes on doc conflicts found while planning

- CLAUDE.md: "Every Postgres query in S4/S3 runs with the workspace RLS context set." The
  identity tables are global ("No (a person can join several workspaces)") and their RLS keys on
  `app.user_id`. This spec uses a user context for identity tables (Q14).
- db doc: "a single SECURITY DEFINER function" for the email lookup, but refresh tokens, Google
  logins and action tokens are also looked up before the user is known (Q14).
- CLAUDE.md zone `apps/control-plane/src/auth` vs service-layouts `modules/identity/` (the
  skeleton spec's Q17, still open; here Q1).
- `.claude/rules/database.md` points to `docs/plan/db-design.md`, which does not exist (skeleton
  spec Q19, still open).
- `apps/control-plane/tsconfig.json` has `erasableSyntaxOnly: true`; NestJS needs legacy
  decorators, which are not erasable and which Node type stripping cannot run (Q2).
- `email_outbox.workspace_id` references `workspaces`, which belongs to Day 3 (Q13).
- `refresh_tokens` has no column tying a token to `users.security_stamp`, yet the stamp
  "invalidates sessions" (Q23).

## 13. Coverage

`.claude/rules/testing.md`: 85% for `packages/crypto`, 70% for S4. Proposal: 85% for
`modules/identity` and `src/auth` too (Q21).

## 14. Open questions

**Structure and toolchain**
1. **Code location and review zone.** Sign-in in `modules/identity/` (service-layouts) and the
   shared guards in `src/auth/` (the CLAUDE.md zone)? Should `modules/identity/` also become a
   human-review zone (your change to CLAUDE.md and CODEOWNERS)? Keep `packages/auth` for service
   tokens only, not created in this task?
2. **Build for decorators.** NestJS needs `experimentalDecorators`; S4's tsconfig has
   `erasableSyntaxOnly`, and Node type stripping cannot run decorators. Options: (a) `tsc` emit
   to `dist/` for S4 (packages stay TS source), (b) SWC (`@swc/core`) for build and
   `unplugin-swc` for Vitest. Step 1 proves the choice. Also: OK to rely only on explicit
   `@Inject(TOKEN)` and never on `emitDecoratorMetadata`?
3. **Validation library.** class-validator + class-transformer as the docs say, given
   class-transformer's slow maintenance? Or a schema library (e.g. zod with a Nest pipe), which is
   a doc change?

**Crypto**
4. **Argon2id.** Which implementation: `argon2` (native, needs `allowBuilds`), `@node-rs/argon2`
   (prebuilt), or Node 24's built-in `crypto.argon2` (no dependency; moves `engines` and CI to
   Node 24)? Parameters: OWASP minimum (m=19 MiB, t=2, p=1) or RFC 9106's second recommendation
   (m=64 MiB, t=3, p=4)? A1's target is "< 300 ms" per sign-in.
5. **Email payload encryption now?** `email_outbox.payload_enc` is NOT NULL and "envelope
   encrypted". Build AES-256-GCM with a local key in `packages/crypto` now (step 5), ahead of
   Day 4? Or defer verification emails to Day 3 (then the verify link cannot be tested until
   then)?
6. **Access token details.** HS256 with a 32-byte secret (only S4 verifies) or EdDSA/ES256?
   Claims: `iss`, `aud`, `sub`, `iat`, `exp`, `jti`, header `typ: at+jwt`, `kid` for rotation:
   which values? Clock tolerance (proposal 5 s)? Should each request also check
   `security_stamp` (one DB read per request), or is a 15-minute window after a password reset
   acceptable?

**Sessions**
7. **Refresh lifetime and races.** Is 14 days sliding (each rotation gets a fresh 14 days) or
   absolute from sign-in? Two browser tabs refreshing at the same moment will trip reuse
   detection and sign the user out everywhere: accept that (the dashboard must do one refresh at
   a time), or allow a short grace window? Does a rotated token past its expiry still trigger
   family revoke (proposal: yes)? A cap on active sessions per user?
8. **Cookie and CSRF.** Cookie name `vf_refresh`, `Path=/api/v1/auth`, host-only on `api.`,
   `SameSite=Strict`: OK? (`__Host-` prefix would force `Path=/`.) CSRF defence = `Origin`
   allow-list + JSON only: OK? Does `POST /auth/logout` need the access token too, or is the
   cookie enough (api.md gives it 401 `VF_UNAUTHENTICATED`)? Local origins: dashboard
   `http://localhost:5173`, API `http://localhost:3000`?
9. **Lockout and rate limits.** How long is the lock after 5 failures (proposal 15 minutes)? Does
   the counter decay or reset only on success? Same 401 while locked (recommended) or a distinct
   code? Per-IP limits on login/signup: in-process (one pod only, needs `@fastify/rate-limit`),
   Redis (S4's Redis user is limited to `cfg:*` today), or none until the WAF (week 5)? Numbers?
   (api.md: "Rate limits … per user are not yet fixed numbers".)

**Sign-up and Google**
10. **Sign-up.** Does sign-up sign the user in (cookie + access token; UI F1 goes straight to
    Create workspace)? Accept that 409 on sign-up reveals registered emails (api.md says so;
    forgot-password hides it)? Password maximum (proposal 128) and Unicode normalisation (NFKC or
    none)? Email rules: ASCII only, or allow internationalised addresses?
11. **Google.** (a) Auto-create an account for a new Google user (UI P02 "Sign up with
    Google")? (b) Existing verified email/password account with the same email: link
    automatically? (c) Existing **unverified** local account: refuse, or link and remove its
    password and revoke its sessions (pre-hijack defence)? (d) Google `email_verified: false`:
    refuse? (e) One Google login per user? (f) On a failed callback, return JSON 400 (api.md) or
    302 to `/login?error=VF_…` (it is a browser navigation)? (g) State cookie: HMAC-signed (api.md
    "signed cookie") or encrypted (hides `return_to` and the PKCE verifier)? 10-minute life? (h)
    Google discovery: lazy with caching (Google down only breaks Google sign-in) or at startup?
    (i) Display name from the `name` claim, falling back to the email's local part?
12. **Verification email.** The worker is Day 3: is "row queued in `email_outbox`" enough for
    this task? Local mail catcher (e.g. Mailpit in Compose) on Day 3? Link format
    `{DASHBOARD_ORIGIN}/verify-email?token=…` (uiux P33)? Does `POST /auth/email/verify` need a
    signed-in user (proposal: no, the token is the proof) and `resend` need one (proposal: yes)?
    Does the sign-up email count toward "3 per hour"?

**Roles and data**
13. **Roles now.** (a) Role matrix + guards + `MembershipReader` port now, with the
    `workspaces`/`memberships` tables and the Prisma reader on Day 3? Or (b) create `workspaces`
    and `memberships` tables in this migration (also needed by `email_outbox.workspace_id`'s FK)?
    Non-member: 403 `VF_FORBIDDEN` ("List members … 403 not a member") or 404 `VF_NOT_FOUND`
    ("also used to hide other tenants' objects")? Cache roles per request only, or a short cache
    (A2 says "< 5 ms (cached)")?
14. **RLS for identity.** OK to read CLAUDE.md's "workspace RLS context" as "user context" for
    the global identity tables? Four narrow SECURITY DEFINER functions (§4.8) instead of the
    doc's "single" one? RLS for `user_action_tokens` (proposal: `own_identity`) and
    `email_outbox` (not in the doc)? `FORCE ROW LEVEL SECURITY` on all of them?
15. **Database logins.** How are `s4_app` and `s4_migrator` created with passwords locally: a
    second init script reading `.env` (only runs on an empty volume), a dev script, or the
    migration creating NOLOGIN roles and you setting passwords? `prisma migrate dev` also needs
    a shadow database (CREATEDB right for the migrator).
16. **Endpoints and bodies.** Is `GET /me` in this task (it needs memberships; Q13)? Are the
    request/response bodies in §4.6 right, or should they be copied from the Postman
    collection first?
17. **Errors.** Add `VF_INTERNAL_ERROR` (500)? Which code when Google's email is unverified? For
    an expired refresh token: `VF_TOKEN_EXPIRED` or `VF_UNAUTHENTICATED`? `VetofluxError` needs a
    `requestId`; add a small `DomainError(code, message)` to `packages/errors` that the HTTP
    filter converts, or pass the request ID into every use case?
18. **Security events.** Should sign-ins, lockouts and refresh-reuse detection go to the audit
    ledger (needs a new event type on a topic; no identity events exist in `db/events.txt`), or
    only to logs for now?
19. **UUIDv7.** `uuid` package, a small hand-written generator, or Prisma's `uuid(7)` default
    (db conventions: "generated in application code")?
20. **Testkit.** Create `packages/testkit` now with the Postgres container and a hand-written
    fake Google OIDC server (no extra dependency beyond `jose`)?
21. **Coverage.** 85% for `modules/identity` and `src/auth` (testing.md says 70% for S4)?
22. **Client IP.** How many proxy hops to trust locally and in production (CloudFront → ALB →
    pod)? Needed for `refresh_tokens.ip` and any IP rate limit.
23. **Password reset and `security_stamp`.** Confirm forgot/reset is a separate task. How should
    a stamp change revoke refresh tokens: revoke the rows directly in the reset transaction (no
    schema change, recommended), or store the stamp on each token (schema change)?
24. **OpenAPI.** Add `@nestjs/swagger` now (the dashboard client is "generated from S4
    OpenAPI") or with the dashboard on Days 6–7? (api.md open question.)

## 15. Answers (3 Dec 2026)

The developer said: "accept all recommendations, split it, and proceed".

- An answer with no mark is the recommendation or proposal written in §4–§14.
- **†** marks an answer Claude filled in because §14 gave no single recommendation. Each †
  answer stands until the developer overrides it. Confirm it before the step that uses it.
- **OPEN** means the question still needs the developer.

### The split
- **Part A (this task):** email and password sign-up and sign-in, email verification,
  refresh-token rotation, roles and deny-by-default guards. Steps 1–9, 11–14, 16–20, 22, 24, 25
  and 26. Google is left out of these steps: step 4 has no HMAC (only the Google state cookie
  needs it), step 17 is the Postgres Testcontainer only, and the step 25 config has no
  `GOOGLE_*` or `OAUTH_STATE_KEY`.
- **Part B (later task, its own branch):** Google sign-in. Steps 10, 15, 21 and 23, plus the HMAC
  functions, the fake Google OIDC server and Q11. Q11 stays open until Part B is planned.

### Answers
1. Sign-in lives in `modules/identity/`, the guards in `src/auth/`, and `packages/auth` is not
   created. Making `modules/identity/` a review zone is recommended, but it is the developer's
   own change to CLAUDE.md and CODEOWNERS; Claude does not make it.
2. † Option (a): no new build dependency. S4 sets `experimentalDecorators` and drops
   `erasableSyntaxOnly`. There is no `emitDecoratorMetadata`, and every injection uses an
   explicit `@Inject(TOKEN)`. Step 1 proves that Vitest's built-in transform handles legacy
   decorators. If it does not, stop and ask before adding `unplugin-swc`.
3. class-validator plus class-transformer, as the docs say. Installed at step 22, not step 1.
4. **`@node-rs/argon2`** (the developer chose it on 3 Dec 2026). Version 2.2.2, last published
   Oct 2026, prebuilt binaries per platform, no install or postinstall script, so
   `allowBuilds` is not touched. It has no associated-data input, so the RFC 9106 Argon2id vector
   (which uses a secret and associated data) cannot be run. The test uses the reference
   implementation's argon2id vector instead ("password", "somesalt", m = 64 MiB, t = 2, p = 1).
   † Parameters: OWASP minimum, m = 19 MiB, t = 2, p = 1, with
   `passwordNeedsRehash` so they can be raised later.
5. † Build it now (step 5), so a verification link is never stored in plain text.
6. † HS256 with a key of at least 32 bytes (only S4 verifies), algorithm pinned.
   - `iss` = `API_PUBLIC_URL`; `aud` = `vetoflux-control-plane`; header `typ: at+jwt` and
     `kid: "1"`; claims `sub`, `iat`, `exp`, `jti`.
   - 5 s clock tolerance.
   - The security stamp is not checked on every request: the 15-minute window is accepted (see
     Q23).
7. † 14 days, absolute from sign-in: a successor keeps its family's expiry.
   - Strict reuse detection with no grace window; the dashboard must refresh one at a time.
   - A rotated token past its expiry still revokes its family.
   - No cap on sessions per user for now.
   - Confirmed by the developer on 3 Dec 2026 (before step 8).
8. Cookie as in §4.6. CSRF defence is the `Origin` allow-list plus JSON-only bodies. Logout needs
   only the cookie, and returns 401 when it is missing or invalid. Local origins are
   `http://localhost:5173` (dashboard) and `http://localhost:3000` (API).
9. 15-minute lock after 5 failures. The counter resets only on success. The same 401 is returned
   while locked. † No per-IP rate limit until the WAF (week 5): no new dependency, and S4's Redis
   user is limited to `cfg:*`.
   Confirmed by the developer on 3 Dec 2026 (before step 12).
10. † Sign-up signs the user in. The 409 on a taken email is accepted (api.md). Passwords are
    12–128 characters, NFKC-normalised before hashing (NIST SP 800-63B). Emails are ASCII only
    for now. Confirmed by the developer on 3 Dec 2026 (before step 6): the length is counted in
    Unicode code points after NFKC.
    Sign-up signing the user in: confirmed by the developer on 3 Dec 2026 (before step 12).
11. Part B. OPEN.
12. A row queued in `email_outbox` is enough. Mailpit comes on Day 3. The link format is
    `{DASHBOARD_ORIGIN}/verify-email?token=…`. Verifying needs no sign-in; resending does. †
    The sign-up email counts toward the 3 per hour.
13. † Option (a): the role matrix, the guards and the `MembershipReader` port now; the
    `workspaces` and `memberships` tables and the Prisma reader on Day 3.
    `email_outbox.workspace_id` is created without its foreign key, and Day 3's migration adds
    it.
    - Changed by the developer on 4 Dec 2026 (before step 16): a non-member gets 403
      `VF_FORBIDDEN`, not 404. A member whose role does not allow the action, and a member with
      an unknown role, get the same code and message, so the response does not say which case
      it was.
    - Roles are read on every request, with no cache.
14. A user context for the identity tables, and four narrow SECURITY DEFINER lookups (§4.8).
    - `user_action_tokens` uses `own_identity`.
    - † `email_outbox`: `s4_app` may only INSERT rows with `workspace_id IS NULL`; the Day 3
      worker gets its own policy.
    - `FORCE ROW LEVEL SECURITY` on every table.
    - Confirmed by the developer on 4 Dec 2026 (before step 18), with these additions:
      - `email_outbox` is INSERT-only for `s4_app`, so the step 19 adapter writes without
        `RETURNING`. `attempts integer NOT NULL DEFAULT 0` and a CHECK on `status` fill gaps in
        the db doc.
      - FORCE makes RLS apply to the table owner, so the SECURITY DEFINER lookups (owned by
        `s4_migrator`) read through a SELECT-only policy `definer_lookup TO s4_migrator`.
      - Each lookup returns only IDs. The adapter then loads the row under `own_identity`.
      - Policies read `NULLIF(current_setting('app.user_id', true), '')::uuid`, so an unset
        context gives zero rows, not an error.
      - `auth_find_external_login` comes with Part B.
15. † A dev init script under `infra/` creates `s4_migrator` (with CREATEDB, for Prisma's shadow
    database) and `s4_app`, with passwords from the local env file. Migrations create no logins.
    Confirmed by the developer on 4 Dec 2026 (before step 18), with these changes:
    - The script is `docker/postgres/init/02-s4-logins.sh`, the existing init folder.
    - `s4_migrator` owns `vf_control`.
    - The passwords are `S4_MIGRATOR_PASSWORD` and `S4_APP_PASSWORD`. Compose passes them in.
    - The developer adds them to the env files.
16. `GET /me` moves to Day 3, because it needs memberships. Bodies as in §4.6.
17. Add `VF_INTERNAL_ERROR` (500). † An expired refresh token returns `VF_UNAUTHENTICATED`. Add
    a small `DomainError(code, message)` to `packages/errors`, which the HTTP filter converts.
    The Google case is Part B.
    Expired refresh token → `VF_UNAUTHENTICATED`: confirmed by the developer on 3 Dec 2026
    (before step 13).
18. † Logs only for now; no new audit event type. Confirmed by the developer on 3 Dec 2026
    (before step 12).
19. The `uuid` package (v7).
20. Create `packages/testkit` now with the Postgres Testcontainer. The fake Google OIDC server
    comes in Part B.
21. 85% coverage for `modules/identity` and `src/auth`.
22. † Taken from config (`TRUST_PROXY_HOPS`): 0 locally, 2 in production (CloudFront → ALB).
    - Changed by the developer on 4 Dec 2026 (step 25): Fastify 5.12.8 refuses hop counts (a
      number trusts nothing, because a direct client could fake its address). Config is now
      `TRUST_PROXY`, a comma-separated list of IPs/CIDR ranges, default empty (trust nobody).
      Production lists the ALB subnets.
    Confirm the production number against the infrastructure.
23. Forgot and reset password are a separate task. On reset, the refresh-token rows are revoked
    in the same transaction; no schema change.
24. `@nestjs/swagger` with the dashboard, on Days 6–7.

### Dependencies approved for Part A (§8)
- **NestJS:** `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-fastify`, `@nestjs/testing`,
  plus their peers `reflect-metadata` and `rxjs`.
- **Fastify:** `@fastify/cookie`, `@fastify/cors`.
- **Validation:** `class-validator`, `class-transformer`.
- **Database:** `prisma`, `@prisma/client`, and the pg driver adapter if needed.
- **Tokens and IDs:** `jose`, `uuid`.
- **Tests:** `testcontainers`, `@testcontainers/postgresql`.

Approved 3 Dec 2026: `@node-rs/argon2` (Q4).

Approved 4 Dec 2026 (before step 18): Prisma pinned to 7.9.1. Two other versions were
rejected:
- The 8.0 release candidate that npm tags `latest`.
- 7.10.x. pnpm's `trustPolicy` refused it as a trust downgrade. 7.0.0–7.9.1 were published by
  GitHub Actions trusted publishing with SLSA provenance. 7.10.0 and 7.10.1 were published by
  the `prismabot` token account without provenance. Re-check 7.10.x or 8.x once releases carry
  provenance again.

Approved 4 Dec 2026 (before step 22): `class-validator` pinned to 0.14.3. The release bot
published every 0.14.x. 0.15.0 is missing from the registry, and 0.15.1 came from a
maintainer's personal account. No version has provenance. `class-transformer` 0.5.1 and
`@fastify/cookie` 11.1.5 (with provenance) as planned.

Approved 4 Dec 2026 (step 22): `fastify` 5.12.8 as a dev dependency of control-plane, for its
types only (`FastifyRequest`, `FastifyReply`, the cookie plugin's additions). It is the exact
version `@nestjs/platform-fastify` 12.6.3 installs, so the lockfile keeps one copy. Bump the two
together.

Step 22 change (developer, 4 Dec 2026): `POST /auth/email/resend` moves to step 24, so the route
never exists without the access-token guard.

`allowBuilds` allows the `@prisma/engines` postinstall (it downloads the schema engine that
`migrate` needs) and blocks the `prisma` preinstall (a Node version check only).

Step 24 decisions (4 Dec 2026):
- Developer: `eslint.config.js` sets `@typescript-eslint/no-extraneous-class` to
  `{ allowWithDecorator: true }`, so NestJS modules (empty or static-only classes carrying
  `@Module()`) pass lint. Undecorated ones are still refused.
- Claude, for review: a malformed `:ws` ID (no `ws_` prefix, not a lowercase UUID) gets the same
  403 `VF_FORBIDDEN` as a non-member and never reaches the database. The start-up check covers
  every method of a controller, not only routed ones, because Nest 12 keeps its route
  constants internal; it reads the `path` metadata key to find `:ws`. Resend takes a JSON `{}`
  body and the access token, and has no Origin check (a bearer header is never sent by a
  browser on its own).

Step 25 decisions (developer, 4 Dec 2026):
- Config names: `S4_DATABASE_URL` (not `DATABASE_URL`; the local env file is shared by every
  service), plus `HOST` (default `127.0.0.1`) and `TRUST_PROXY` (Q22 above). `JWT_SIGNING_KEY`
  and `EMAIL_PAYLOAD_KEY` are base64: at least 32 bytes and exactly 32 bytes. `DASHBOARD_ORIGIN`
  must be a bare origin. Google and `OAUTH_STATE_KEY` wait for Part B.
- `@fastify/cors` 11.4.3 registered directly (same version Nest installs). The origin is a
  function, so any other origin gets no CORS header at all.
- Request logging: Fastify's own lines through the S4 logger, with serializers that keep only
  `req: { method, route }` (the route pattern, never the URL) and `res: { statusCode }`. The
  request ID label is `request_id`, set through Fastify's `LogController`.
- `fastify` 5.12.8 moved from devDependencies to dependencies (`LogController` is a runtime
  import). Same version, already installed through Nest.
- `packages/logger` bug fixed in this step: `keepRedaction` built every grandchild from the
  root logger, dropping the bindings and serializers of the loggers between. Regression tests
  added first.
- Three tests written by test-author were corrected with the developer's approval: Fastify writes
  `req` only on "incoming request", and the e2e flow makes 7 requests, not 8. No security
  assertion was removed.
- Until Day 3, `NoMembershipReader` finds no membership: every `:ws` route returns 403.

Review fixes (step 26, 5 Dec 2026; developer asked for the necessary ones):
- Sign-in never runs Argon2id inside a unit of work: a short lookup, the check with no
  connection held, then a short unit of work that re-reads the user under its row lock and
  records the result. A password changed during the check is refused and not counted (event
  reason `changed_during_check`); an account locked during the check refuses a right password.
- Database limits are explicit: pool of 10, 2 s to connect, `statement_timeout` 5 s,
  `lock_timeout` 2 s, `idle_in_transaction_session_timeout` 10 s; a unit of work waits at most
  2 s for a connection and runs at most 5 s.
- An unreachable database or a hit time limit gives 503 `VF_DEPENDENCY_UNAVAILABLE`
  (retryable) with a fixed message (§10). Other 5xx errors stay 500 `VF_INTERNAL_ERROR`.
- Refresh and sign-out drop the cookie only when the server refused the token
  (`VF_UNAUTHENTICATED`, `VF_REFRESH_REUSED`), or after the revoke is saved. On a 5xx the
  cookie stays, so an outage signs nobody out and a failed sign-out can be retried.
- A failed dummy hash is not cached: the next sign-in tries again.
- Outbox associated data is `vf_control/email_outbox/<id>/<template>/<to_email lower-cased>`
  (§4.5's form, plus template and recipient), so a changed recipient cannot decrypt the link.
- Refresh and sign-out take a JSON `{}` body (CSRF defence, Q8), like resend.
- Still open for the developer: review finding #4 (a lock that expires leaves the count at 5,
  so one more failure locks again; with no password reset yet, someone who knows an email can
  keep that account locked). Changing it changes Q9.

Still needing a decision: anything for Part B.
