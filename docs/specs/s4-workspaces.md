# Spec · s4-workspaces

Status: APPROVED 9 Dec 2026; open questions in §12 answered 9 Dec 2026 (Q9, Q13, Q26 differ from the
draft; the design below follows the answers; §3.9 and the Q26 parts of the step list are new and
need your review) · Branch: `feat/s4-workspaces`, one PR (Q23) · Planned: 9 Dec 2026
Source: `docs/plan/timeline.md` Week 1, Day 3
**Depends on:** `docs/specs/s4-foundation.md` (guards, RLS helpers, test harness) and
`docs/specs/s4-sign-in.md` (identity, `AuthorizeWorkspaceAction`, the email outbox writer).

> "Day 3: workspaces, members and invites; email outbox worker" (timeline.md, Week 1)

**Goal:** a signed-in user can create workspaces, list them, see and manage members and roles,
invite teammates by an emailed one-time link that only the invited mailbox can accept, and every
queued email (sign-up and invite) is actually delivered by a separate worker that never leaks the
link.

**Out of scope:** `PATCH /workspaces/{ws}` (it "publishes a new gateway config": Day 5), archive
(`DELETE /workspaces/{ws}`), search, notifications, `PATCH /me`, forgot/reset password (s4-sign-in
Q20), the Kafka relay for `outbox_events` (Q15), SES in AWS (Week 5 Day 5), dashboard pages.
Confirmed by Q3. `Idempotency-Key` on the two POSTs of this task is **in** scope (Q26, §3.9).

Paths are relative to `apps/control-plane/` unless they start with `packages/`, `docker/` or
`docs/`. Where an open question changes the design, the design below follows the
**recommended** answer and says so; nothing is built on a guess before the question is answered.

---

## 1. Human-review zones (read first)

| Path | Why it is a zone | Steps |
|---|---|---|
| `src/modules/identity/` | CLAUDE.md zone. Authorization moves out (Q1), a profile use case is added, the outbox adapter moves onto the shared payload codec | 3, 4, 5, 27, 43 |
| `src/app.module.ts`, `src/app-overrides.ts`, `src/app.factory.ts` | Guard bindings: `WORKSPACE_AUTHORIZER` is rebound to the workspaces module | 4, 41 |
| `src/shared/interface/http/` | CLAUDE.md zone. New `@CurrentWorkspace()` decorator | 34 |
| `prisma/migrations/` | CLAUDE.md zone. New tables, RLS policies, SECURITY DEFINER functions, grants, a new login's rights | 25, 26, 43 |
| `packages/events/proto/**/*.proto` | CLAUDE.md zone (`any *.proto`). `ConfigChanged` message (only if Q15 = in) | 24 |
| `package.json` (control-plane), lockfile, `pnpm-workspace.yaml` | CODEOWNERS. `@vetoflux/events` dependency, a mail dependency (Q16), the worker start script | 30, 33, 42 |
| `src/main-email-worker.ts`, `src/email-worker.module.ts` | Startup wiring and the database-role check for a second process (treated like `app.factory.ts`) | 42 |
| `docker/postgres/init/`, `docker-compose.yml`, `.env.example` | Not a listed zone. Listed because they create the new `s4_system` login and (Q16) a mail catcher | 26, 33 |
| `packages/errors/catalog.yaml` | Not a zone. Adds two public codes | 2 |

Steps that touch one of these are marked **[HRZ: …]** in §5.

## 2. Contracts touched

### 2.1 HTTP endpoints (quoted from `docs/plan/api.md`, "S4 Control Plane API · 1")

| Endpoint | Method and path | Success | Error | Action (§2.2) |
|---|---|---|---|---|
| Get current user | `GET /me` | 200 user + workspaces and roles | 401 `VF_TOKEN_EXPIRED` | none (no `{ws}`) |
| Create workspace | `POST /workspaces` | 201 workspace, caller is owner | 409 `VF_CONFLICT` slug taken | none |
| List my workspaces | `GET /workspaces` | 200 page of workspaces | 400 `VF_VALIDATION_FAILED` invalid cursor | none |
| Get workspace | `GET /workspaces/{ws}` | 200 workspace and settings | 404 `VF_NOT_FOUND` | `read` |
| List members | `GET /workspaces/{ws}/members` | 200 members and roles | 403 `VF_FORBIDDEN` not a member | `read` |
| Change member role | `PATCH /workspaces/{ws}/members/{member_id}` | 200 role changed | 409 `VF_LAST_OWNER` | `manage_members` |
| Remove member | `DELETE /workspaces/{ws}/members/{member_id}` | 204 | 404 `VF_NOT_FOUND` | `manage_members` |
| List invites | `GET /workspaces/{ws}/invites?status=open` | 200 invites | 403 `VF_FORBIDDEN` owners and admins only | `manage_members` |
| Invite a teammate | `POST /workspaces/{ws}/invites` | 201 invite emailed (role admin, approver or viewer; owner is only given by changing a member's role) | 409 `VF_CONFLICT` open invite exists | `manage_members` |
| Accept invite | `POST /invites/accept` | 200 joined | 410 `VF_INVITE_EXPIRED` | none (signed in, not yet a member) |
| Cancel invite | `DELETE /workspaces/{ws}/invites/{invite_id}` | 204 | 409 `VF_CONFLICT` already accepted | `manage_members` |

"Every row also returns the common errors from Conventions (401, 403, 400, 429, 500)."

Rules quoted from api.md that this task must honour:
- "The last owner can never be removed or demoted (`VF_LAST_OWNER`)."
- "**IDs** carry a readable prefix in the public API: `ws_`, `usr_`, … Inside the databases they
  are UUIDv7." (No prefix is listed for memberships or invites: Q13.)
- "**Lists** use cursor pagination: `?limit=50&cursor=…`, response has `next_cursor` (null on the
  last page)."
- "**Updates** send back the `version` they read. A stale version returns
  `409 VF_VERSION_CONFLICT`."
- "Emails are queued in `email_outbox` and sent by a background worker in S4, so a slow mail
  provider never slows the API."
- uiux.md: "Invites give admin, approver or viewer. Owner is only given by changing a member's
  role, so a stray invite link can never hand over a workspace." "Accept invite [P03] …: invited
  email fixed, Google or password, then the workspace." X03: "invite (join link, inviter,
  workspace)". P03 path: `/invite/:token` (Q7).
- s4-sign-in §11 (decided): "Missing membership → 403 `VF_FORBIDDEN` (api.md Members row), not
  404." So `GET /workspaces/{ws}` for a non-member is 403 from the guard; 404 is a malformed
  `ws_` id (foundation §4.8). Q27 asks whether that matches the api.md example.

Request and response bodies are Postman examples, not in `docs/plan/`. §3.7 proposes them (Q25).

### 2.2 Roles (api.md "Roles", already encoded by s4-sign-in step 9)

| Action | Owner | Admin | Approver | Viewer |
|---|---|---|---|---|
| Read any page or list | Yes | Yes | Yes | Yes |
| Invite members, list invites, change roles, remove members | Yes | Yes | No | No |
| Archive the workspace | Yes | No | No | No |

(The other five rows are unchanged and unused here.) The table does not say who may grant or
remove the **owner** role: Q4.

### 2.3 Tables (quoted from `docs/plan/db/s4-control-plane.md`)

- **`workspaces`** ("the tenant itself"): `id uuid PK` "This is the `workspace_id` everywhere";
  `slug text NOT NULL, unique, CHECK ^[a-z0-9-]{3,40}$` "Used in URLs"; `name text NOT NULL,
  1–100 chars`; `status text NOT NULL, CHECK in (active, suspended, archived)`; `time_zone text
  NOT NULL DEFAULT UTC` "IANA name"; `active_policy_version_id uuid FK → policy_versions,
  DEFERRABLE` "Null until the first publish"; `config_version bigint NOT NULL DEFAULT 0`;
  `fail_mode_write_tools text NOT NULL DEFAULT closed, CHECK in (closed, open)`;
  `fail_mode_read_tools text NOT NULL DEFAULT open, CHECK in (closed, open)`;
  `audit_retention_class text NOT NULL DEFAULT 1y, CHECK in (30d, 1y, 3y, 7y)`; "standard columns
  + `created_by`, `archived_at`"; added: `daily_budget_micros bigint` "(null = no cap)",
  `restore_llm_replies boolean NOT NULL DEFAULT true`. Index: unique `slug`.
  `policy_versions` does not exist yet, so `active_policy_version_id` is created **without** its
  FK; the policies task adds it (the same pattern s4-sign-in used for `email_outbox.workspace_id`).
- **`memberships`**: `id uuid PK`; `workspace_id NOT NULL FK → workspaces`; `user_id NOT NULL FK →
  users`; `role text NOT NULL, CHECK in (owner, admin, approver, viewer)`; `invited_by uuid FK →
  users`; `created_at`, `updated_at`, `version`; `uq_memberships__workspace_id__user_id` "One role
  per person per workspace"; index `(user_id)` (A1 "my workspaces").
  "Every workspace keeps at least one owner. A check constraint cannot see other rows, so S4
  enforces this in the same transaction that changes a role, with a row lock on the workspace."
- **`invites`**: `id uuid PK`; `workspace_id NOT NULL FK → workspaces`; `email citext NOT NULL`;
  `role text NOT NULL, CHECK in (admin, approver, viewer)`; `token_hash bytea NOT NULL, unique`
  "The link carries the token; only its hash is stored"; `expires_at timestamptz NOT NULL` "7
  days"; `accepted_at`, `accepted_by`; `created_by`, `created_at`; unique `(workspace_id, email)
  WHERE accepted_at IS NULL` "One open invite per email".
  Cancel is a hard delete: db conventions "Hard delete only for short-lived or private data:
  expired sessions, invites". (There is no `cancelled_at` column.)
- **`email_outbox`** (exists, s4-sign-in): this task adds the FK `workspace_id → workspaces`
  (decided in s4-sign-in §11: "Day 3 adds the FK in its own migration"), an INSERT policy for the
  `invite` template, the worker's login and policy, and the columns of Q18/Q19.
  Quoted: "`attempts`, `last_error` … Retries with backoff"; index `(status, created_at)` "Worker
  picks queued rows with `FOR UPDATE SKIP LOCKED`"; "The row is written in the same transaction as
  the invite or token, so an email is never lost or sent for a rolled-back change. After sending,
  the worker clears `payload_enc` so the link does not stay in the database."
- **`outbox_events`** (only if Q15 = in): `id uuid PK` "Also the Kafka event's `event_id`";
  `workspace_id uuid NOT NULL` "Kafka message key"; `topic text NOT NULL`; `event_type text NOT
  NULL`; `schema_version integer NOT NULL`; `payload bytea NOT NULL` "Protobuf-encoded event";
  `created_at`; `published_at`; `attempts integer NOT NULL DEFAULT 0`; `last_error text`; index
  `(created_at) WHERE published_at IS NULL`.

Row-level security quoted from the doc:

| Policy | Applies to | Condition |
|---|---|---|
| `tenant_isolation` | Every tenant-owned table | "`workspace_id = current_setting('app.workspace_id')::uuid`" |
| `own_memberships` | `memberships` (read only) | "`user_id = current_setting('app.user_id')::uuid`, so sign-in can list a person's workspaces before one is chosen" |
| `system_jobs` | `outbox_events`, `config_publications` | "Login `s4_system` only, all rows" |

The doc does **not** give policies for `workspaces` itself, for accepting an invite (the
accepter is not yet a member), for the worker on `email_outbox`, or for reading other members'
names and emails (`users` is `own_identity`). §3.5 proposes them; Q8, Q12, Q14 and Q17 ask.

Retention (doc): "`invites` | Delete 30 days after expiry or acceptance"; "`signup_requests` |
Delete 90 days after `created_at`" (s4-sign-in E-Q4: "a follow-up, built with the Day 3 outbox
worker"). Q22.

### 2.4 Kafka events (only if Q15 = in)

Topic `vf.config-changes.v1` (events.txt): event types "`agent.*`, `key.*`, `upstream.*`,
`credential.rotated`, `policy.*`, `membership.*`, `workspace.settings_changed`"; producer S4;
consumers S5, S6, S3. Message `ConfigChanged` (events.txt): `change_type` "string, equal to
event_type" (`membership.role_changed …`), `entity_type`, `entity_id`, `entity_name_at_event`
"Snapshot", `actor_user_id` "Empty for system jobs", `actor_ip` "Dashboard user's IP",
`changed_fields` "Names only …; never values of secrets", `summary` "never contains secrets",
`config_version`, `policy_version_no`. "S4 sends its events on both topics through its outbox,
so a change and its event are always saved together."

No `.proto` for `ConfigChanged` exists yet (`packages/events` has only the envelope). The exact
event type names for workspaces and invites are not in the doc: Q15.

### 2.5 Error codes (`packages/errors/catalog.yaml`)

New, both named in api.md:

| Code | HTTP | Retryable | Used by |
|---|---|---|---|
| `VF_LAST_OWNER` | 409 | false | Change member role, Remove member |
| `VF_INVITE_EXPIRED` | 410 | false | Accept invite |

Existing codes used: `VF_VALIDATION_FAILED`, `VF_TOKEN_INVALID` (Q9), `VF_UNAUTHENTICATED`,
`VF_FORBIDDEN`, `VF_NOT_FOUND`, `VF_CONFLICT`, `VF_VERSION_CONFLICT`, `VF_RATE_LIMITED` (Q11),
`VF_DEPENDENCY_UNAVAILABLE`, `VF_INTERNAL`.

### 2.6 Not touched
No gRPC, no Redis keys, no S1/S2 code.

## 3. Design

### 3.1 Module boundaries (Q1, Q2)

Recommended (Q1 = A): a new module `src/modules/workspaces/` owns the Workspace aggregate
(`workspaces`, `memberships`, `invites`) **and** authorization data: `Role`, `WorkspaceAction`,
`RolePermissions`, `MembershipRepository`, `AuthorizeWorkspaceAction` and the guard adapter move
here from identity unchanged (git mv, tests moved with them). Identity keeps authentication only.
This removes the need for identity to read a table it does not own, and gives one dependency
direction: `workspaces → identity` (through `identity/index.ts`), never back.

A second new module `src/modules/email-delivery/` owns the worker. It reads `email_outbox` as the
`s4_system` login in its own process (§3.6).

Cross-module needs, each through `index.ts` only:
- workspaces needs the caller's email and display name (accept-invite email match, inviter name in
  the invite email): new identity use case `GetUserProfile` exported from `identity/index.ts`,
  called from a workspaces adapter behind the `UserDirectory` port.
- `GET /me` = user + memberships: served by the workspaces module (it already depends on
  identity; identity cannot import workspaces without a cycle). Q1.

Shared code (Q2, recommended B): `EmailAddress`, `TokenHash` and `UserId` are needed by both
modules with the same rules (the bare-mailbox `EmailAddress` from s4-sign-in step 47a must not
drift). Recommended: move them to `src/shared/domain/value-objects/` (a new, narrow exception to
"shared holds plumbing only", recorded in `conventions.md` §3.3). `SystemClock`,
`UuidV7IdGenerator`, `RandomOpaqueTokenFactory` and `prisma-unique-violation.ts` move to
`src/shared/infrastructure/{system,crypto,prisma}/`. Ports (`Clock`, `IdGenerator`,
`OpaqueTokenFactory`) stay declared per module: they are one-method interfaces and TypeScript
matches them structurally. Common fakes move to `test/fakes/shared/services/` (where
`call-recorder.ts` already is).

### 3.2 Domain: workspaces (`src/modules/workspaces/domain/`)

Value objects (`domain/value-objects/`), immutable, static `create()` throwing `DomainError`:

| File | Type | Invariant |
|---|---|---|
| `workspace-id.value-object.ts` | `WorkspaceId` | A lowercase canonical UUID |
| `workspace-slug.value-object.ts` | `WorkspaceSlug` | `^[a-z0-9-]{3,40}$` (doc CHECK). No trimming or lower-casing: what is stored is what was sent |
| `workspace-name.value-object.ts` | `WorkspaceName` | Trimmed, 1–100 code points, no control characters (it goes into emails) |
| `time-zone.value-object.ts` | `TimeZone` | A zone name `Intl.DateTimeFormat` accepts, stored as sent (lookup ignores case). Raw offsets (`+05:30`) are refused: Postgres reads them with POSIX signs. Decided 9 Dec 2026 at step 6: `Intl.supportedValuesOf("timeZone")` lists old names on Node 22 / ICU 78 (`Asia/Calcutta`, not `Asia/Kolkata`) |
| `role.value-object.ts` (moved) | `Role` | `owner`, `admin`, `approver`, `viewer` |
| `workspace-action.value-object.ts` (moved) | `WorkspaceAction` | The eight actions |
| `invite-role.value-object.ts` | `InviteRole` | `admin`, `approver` or `viewer`; `owner` is refused (uiux: "a stray invite link can never hand over a workspace"). `toRole()` widens it |
| `invite-id.value-object.ts`, `membership-id.value-object.ts` | `InviteId`, `MembershipId` | UUIDs |

Entities (`domain/entities/`), private constructor, factories, no setters:
- `workspace.entity.ts` → `Workspace.create({ id, slug, name, timeZone, createdBy, now })`: status
  `active`, doc defaults for fail modes, retention, `restore_llm_replies`, `config_version` 0,
  `version` 1. `Workspace.restore(...)` for the mapper. `isActive()`.
- `membership.entity.ts` → `Membership.grantOwner({ id, workspaceId, userId, now })` (creation
  only), `Membership.fromInvite({ id, invite, userId, now })` (role and `invitedBy` from the
  invite, never from input), `changeRole(role, now)` (bumps nothing itself; `version` checked on
  save), `restore`.
- `invite.entity.ts` → `Invite.issue({ id, workspaceId, email, role: InviteRole, tokenHash,
  createdBy, now })`: `expiresAt` = now + `INVITE_LIFETIME_DAYS` (7, doc), never an input.
  `isExpiredAt(now)` (at or after `expiresAt`), `isAccepted()`,
  `accept({ userId, userEmail, now })`: refuses accepted (Q9 code), expired
  (`VF_INVITE_EXPIRED`), email not equal ignoring case (`VF_FORBIDDEN`, one message that never
  names the invited address); sets `acceptedAt`, `acceptedBy` once.
  `assertCancellable()`: `VF_CONFLICT` when accepted.

Domain services (`domain/services/`, pure):
- `role-permissions.ts` (moved, unchanged).
- `ownership-rules.ts` → `OwnershipRules`:
  `checkRoleChange({ actorRole, targetCurrentRole, newRole, ownerCount })` and
  `checkRemoval({ actorRole, targetRole, ownerCount, actorIsTarget })`. `VF_LAST_OWNER` when the
  change would leave zero owners; the owner-grant rules of Q4 (recommended: only an owner may give
  or take the owner role or remove an owner; an admin may change and remove admins, approvers and
  viewers). Every cell is a named test.

### 3.3 Domain: email delivery (`src/modules/email-delivery/domain/`)

- `value-objects/email-template.value-object.ts` → `EmailTemplate`: the four doc templates.
- `value-objects/email-payload.value-object.ts` → `EmailPayload`: the decrypted fields per
  template, validated (each link must start with the configured dashboard origin, Q21);
  `toString()`/`toJSON()` return `"[redacted]"` like `PlainPassword`, so it cannot reach a log.
- `entities/outbound-email.entity.ts` → `OutboundEmail`: `{ id, template, toEmail, attempts,
  status, nextAttemptAt }`; `markSent(providerMessageId, now)`, `recordTransientFailure(category,
  now, policy)` (back to `queued` with a later `nextAttemptAt`, or `failed` once attempts run out),
  `recordPermanentFailure(category, now)`. `lastError` is one of a fixed set of category codes
  (`provider_rejected`, `provider_unavailable`, `timeout`, `payload_unreadable`, `link_expired`;
  review 10 Dec 2026 adds `link_off_origin` and `row_invalid`),
  never provider text (it can quote the address).
- `services/retry-policy.ts` → `RetryPolicy.nextAttemptAt(attempts, now) | null` (Q18 numbers).
- `services/email-composer.ts` → `EmailComposer.compose(template, payload) → { subject, text }`.
  Plain text only (Q21). Workspace and inviter names are inserted as plain text, cut to their
  maximum length, with line breaks removed (they are user-chosen).

### 3.4 Application

#### Workspaces use cases (`src/modules/workspaces/application/use-cases/`, grouped by feature
because the folder passes ten files; each has a `.test.ts` beside it)

| File | Class | What it does |
|---|---|---|
| `members/authorize-workspace-action.use-case.ts` (moved) | `AuthorizeWorkspaceAction` | Unchanged, plus: `findRole` returns null unless the workspace is `active` (Q14), so a suspended or archived workspace is denied |
| `workspaces/create-workspace.use-case.ts` | `CreateWorkspace` | Validates slug, name, time zone (before any I/O); new `WorkspaceId`; Q11 per-user cap; `asNewWorkspace(id, userId)`: add workspace (slug unique index → `VF_CONFLICT`), add the owner membership, record `workspace.created` (Q15). Returns the workspace and role. With an `Idempotency-Key`, the key is claimed first in the same transaction (§3.9) |
| `workspaces/list-my-workspaces.use-case.ts` | `ListMyWorkspaces` | `asUser`: the caller's memberships joined to active workspaces, keyset page by workspace id (UUIDv7 is time-ordered), `limit` 1–100 |
| `workspaces/get-workspace.use-case.ts` | `GetWorkspace` | `asWorkspace`: load by id; missing (only possible in a race) → `VF_NOT_FOUND` |
| `workspaces/get-current-user.use-case.ts` | `GetCurrentUser` | `UserDirectory.profileOf(userId)` + the caller's memberships with workspace id, slug, name and role (`GET /me`) |
| `members/list-members.use-case.ts` | `ListMembers` | `asWorkspace`: member profiles through `MemberProfileRepository` (Q12) |
| `members/change-member-role.use-case.ts` | `ChangeMemberRole` | `asWorkspace`: lock the workspace row (doc rule), load the actor's membership and the target membership by its `MembershipId` (Q13), count owners, `OwnershipRules.checkRoleChange`, `version` check → `VF_VERSION_CONFLICT`, save, record `membership.role_changed`; when the new role cannot `manage_members`, delete the target's open invites and record `membership.invite_cancelled` for each (review, 10 Dec 2026). Unknown target → `VF_NOT_FOUND` |
| `members/remove-member.use-case.ts` | `RemoveMember` | Same lock and count; `OwnershipRules.checkRemoval`; delete the membership; record `membership.removed`; delete the target's open invites in this workspace and record `membership.invite_cancelled` for each (review, 10 Dec 2026), so an invite they planted cannot bring them back. Access ends on the target's next request, because roles are looked up per request and never cached or put in the access token |
| `invites/create-invite.use-case.ts` | `CreateInvite` | `EmailAddress`, `InviteRole` first. `asWorkspace`: claim the `Idempotency-Key` if sent (§3.9); Q11 rate limit (invite emails queued for this workspace in the last hour, counted from `email_outbox`); the email already a member → `VF_CONFLICT`; an open unexpired invite → `VF_CONFLICT`; an open expired one is deleted first (Q10); `OpaqueTokenFactory.create()`; add the invite (hash only); `enqueueInviteEmail({ toEmail, inviteUrl, workspaceName, inviterName, role, expiresAt })`; record the event. Returns the invite, **never** the token |
| `invites/list-invites.use-case.ts` | `ListInvites` | `asWorkspace`: `status=open` = not accepted (expired ones included, flagged, so an admin can re-invite) |
| `invites/cancel-invite.use-case.ts` | `CancelInvite` | `asWorkspace`: lock by id; missing → `VF_NOT_FOUND`; accepted → `VF_CONFLICT`; delete; record the event |
| `invites/accept-invite.use-case.ts` | `AcceptInvite` | `hashOf(token)` (empty or over-long tokens fail as `VF_TOKEN_INVALID` before any I/O); `UserDirectory.profileOf(userId)`; `asInviteToken(userId, hash)`: `findByHashForUpdate` → none → `VF_TOKEN_INVALID`; `invite.accept(...)` (expired, used, email mismatch); workspace not active → `VF_TOKEN_INVALID`; already a member (Q9) → save the accepted invite, add no membership, change no role, record no `membership.added`, and return the existing role; else add `Membership.fromInvite`; save the invite; record `membership.added`. Returns workspace id and role |

Repository ports (`application/ports/repositories/`), only the methods the use cases call:

| File | Port | Methods |
|---|---|---|
| `workspace.repository.port.ts` | `WorkspaceRepository` | `add`, `findById`, `lockById` (FOR UPDATE), `countCreatedBy(userId)` (Q11) |
| `membership.repository.port.ts` (moved, grown) | `MembershipRepository` | `findRole(workspaceId, userId)`, `findByUser(workspaceId, userId)`, `findById(workspaceId, membershipId)` (Q13), `listForUser(userId, page)`, `countOwners(workspaceId)`, `add`, `save` (version check), `remove` |
| `invite.repository.port.ts` | `InviteRepository` | `add`, `findOpenByEmail(workspaceId, email)`, `findByIdForUpdate`, `findByHashForUpdate`, `listOpen(workspaceId, page)`, `save` (`accepted_at`/`accepted_by` only), `remove`, `removeOpenCreatedBy(workspaceId, createdBy)` (review, 10 Dec 2026) |
| `member-profile.repository.port.ts` | `MemberProfileRepository` | `list(workspaceId, page) → { membershipId, userId, email, displayName, role, version, joinedAt }[]` (paged by membership id, Q24), `isMemberByEmail(workspaceId, email)` |
| `invite-email-outbox.repository.port.ts` | `InviteEmailOutboxRepository` | `enqueueInviteEmail(...)` (the adapter encrypts), `countQueuedSince(workspaceId, since)` (Q11: a definer function, so cancelled invites still count and `s4_app` still cannot read the table) |
| `idempotency-key.repository.port.ts` | `IdempotencyKeyRepository` | `claim({ userId, scope, key, requestHash, now }) → { status: "new" } \| { status: "replay", result } \| { status: "mismatch" }`, `complete(id, result)` (Q26, §3.9) |
| `config-change-outbox.repository.port.ts` | `ConfigChangeOutboxRepository` | `record({ workspaceId, eventType, entityType, entityId, actorUserId, actorIp, changedFields, summary, occurredAt })` (only if Q15 = in) |

Service ports (`application/ports/services/`):

| File | Port | Job |
|---|---|---|
| `workspaces-transaction.port.ts` | `WorkspacesTransaction` | `asUser(userId, work)` (`app.user_id` only: list, `/me`, authorizer); `asWorkspace({ workspaceId, userId }, work)` (both settings; every `{ws}` route, after the guard); `asNewWorkspace(workspaceId, userId, work)` (both settings, for creation); `asInviteToken(userId, tokenHash, work)` (`app.user_id` + `app.invite_token_hash`, Q8). Each hands `work` a bag of the repositories above bound to that transaction |
| `user-directory.port.ts` | `UserDirectory` | `profileOf(userId) → { userId, email, displayName } \| null` |
| `opaque-token-factory.port.ts` | `OpaqueTokenFactory` | `create() → { value, hash }`, `hashOf(value)` |
| `clock.port.ts`, `id-generator.port.ts` | `Clock`, `IdGenerator` | as in identity |

Settings by constructor: `dashboardOrigin`, `invitePath` (Q7), `inviteLimitPerHour` and
`workspacesPerUser` (Q11).

#### Email-delivery use case (`src/modules/email-delivery/application/`)

| File | Class | What it does |
|---|---|---|
| `use-cases/deliver-queued-emails.use-case.ts` | `DeliverQueuedEmails` | `execute({ max })`: up to `max` times, one transaction each: claim the oldest due queued row (`SKIP LOCKED`); a row it cannot load → `failed` (`row_invalid`, review 10 Dec 2026); payload unreadable → `failed` (`payload_unreadable`), not sent; link decrypts but is off the worker's `DASHBOARD_ORIGIN` → transient (`link_off_origin`, kept with backoff; the job logs an error); link already expired (Q20) → `failed` (`link_expired`); else `EmailComposer` → `EmailSender.send` with the row id as the message ID; outcome → `markSent` (and clear the payload) / transient (`RetryPolicy`) / permanent. Returns counts `{ sent, retried, failed, linkOffOrigin }`. Stops early when nothing is due |

Ports: `ports/repositories/outbound-email.repository.port.ts` → `OutboundEmailRepository`
(`claimNextDue(now) → { email: OutboundEmail, payload: EmailPayload | null } | null`, `save`);
`ports/services/email-delivery-transaction.port.ts` → `EmailDeliveryTransaction.run(work)`;
`ports/services/email-sender.port.ts` → `EmailSender.send({ messageId, to, subject, text }) →
{ outcome: "sent", providerMessageId } | { outcome: "rejected" }`; a timeout or network failure
throws `VF_DEPENDENCY_UNAVAILABLE` (transient); `ports/services/clock.port.ts`.

Identity (step 5): `application/use-cases/get-user-profile.use-case.ts` → `GetUserProfile`:
`asUser(userId)`, returns `{ userId, email, displayName }` or null. Exported from
`identity/index.ts`.

### 3.5 Database (Q8, Q12, Q14, Q17, Q18, Q19 decide the details)

Migration `prisma/migrations/<ts>_workspaces/` (new; the identity migration is applied by then and
is never edited) with models in `prisma/schema/workspaces.prisma`:
- The three §2.3 tables, CHECKs (`ck_workspaces__slug`, `ck_workspaces__name_length`,
  `ck_memberships__role`, `ck_invites__role`, `ck_invites__expires_at` (after `created_at`, under
  `created_at` + 7 days + 1 minute, like `signup_requests`)), indexes per the doc and an index on
  every FK column not already covered (`memberships(invited_by)`, `invites(created_by)`,
  `invites(accepted_by)`).
- `email_outbox`: `fk_email_outbox__workspace_id`, index on it; INSERT policy
  `invite_email_insert` for `s4_app`: `workspace_id = app.workspace_id AND template = 'invite'`.
- `ENABLE` + `FORCE ROW LEVEL SECURITY` on the three tables. Proposed policies (no policy means
  no access; each USING/WITH CHECK uses the `NULLIF(current_setting(…, true), '')` form of
  `own_identity`). Q8, Q12 and Q14 accepted these as written:

| Policy | Table, command | Condition | Why |
|---|---|---|---|
| `tenant_isolation` | `workspaces` SELECT, UPDATE | `id = app.workspace_id` | doc rule, the tenant is its own id |
| `member_workspaces` | `workspaces` SELECT | `id IN (memberships of app.user_id)` | List my workspaces, `/me`, the authorizer's active check (Q14) |
| `workspace_creation` | `workspaces` INSERT | `id = app.workspace_id AND created_by = app.user_id` | Creation runs before any membership exists |
| `invite_workspace` | `workspaces` SELECT | `id IN (invites with token_hash = app.invite_token_hash)` | Accepting: the invitee is not a member yet, and AcceptInvite checks the workspace is active (decided 9 Dec 2026 at step 30; own migration `20261209000003_invite_workspace`) |
| `own_memberships` | `memberships` SELECT | `user_id = app.user_id` | doc |
| `tenant_isolation` | `memberships` SELECT, UPDATE, DELETE | `workspace_id = app.workspace_id` | doc; INSERT deliberately excluded |
| `owner_at_creation` | `memberships` INSERT | `role = 'owner' AND user_id = app.user_id AND workspace_id = app.workspace_id` and the workspace's `created_by = app.user_id` and it has no membership yet | A bug in another path cannot add an owner |
| `invite_acceptance` | `memberships` INSERT | `user_id = app.user_id` and an unaccepted, unexpired invite with `token_hash = app.invite_token_hash`, the same `workspace_id` and `role`, and `email` = the caller's email | The database itself refuses a membership no invite backs (Q8) |
| `tenant_isolation` | `invites` ALL | `workspace_id = app.workspace_id` | admins manage invites |
| `own_invite` | `invites` SELECT, UPDATE | `token_hash = app.invite_token_hash`; UPDATE WITH CHECK `accepted_by = app.user_id AND accepted_at IS NOT NULL` | accept, like `own_signup_request_use` |

- `workspaces_member_profiles(p_workspace_id uuid)` SECURITY DEFINER (Q12): returns rows only
  when `p_workspace_id = app.workspace_id` and `app.user_id` is a member of it; columns
  membership id, user id, role, version, joined at, email, display name, nothing else. Same
  rules as the identity functions: `search_path = pg_catalog, public, pg_temp`, schema-qualified
  names, owned by `s4_migrator`, `EXECUTE` revoked from `PUBLIC`, granted to `s4_app` only.
- `workspaces_invite_emails_since(p_workspace_id uuid, p_since timestamptz) → integer` SECURITY
  DEFINER (Q11): counts `email_outbox` rows with `template = 'invite'` for that workspace since
  `p_since`, only when `p_workspace_id = app.workspace_id`. In any other context it raises an
  error instead of returning 0, because a wrong context is a bug, not "no invites", and a 0 would
  let the limit pass. Same definer rules as above.
- `workspaces_count_created_by(p_user_id uuid) → integer` SECURITY DEFINER VOLATILE (Q11; added
  by the review, 10 Dec 2026): counts every workspace with `created_by = p_user_id`, including
  ones the user has left, which row-level security would hide. Raises unless
  `p_user_id = app.user_id`, and takes a per-user `pg_advisory_xact_lock` first, so parallel
  creates by one user count one after the other. Same definer rules as above.
- `idempotency_keys` (Q26, §3.9): `id uuid PK`; `user_id uuid NOT NULL FK → users ON DELETE
  CASCADE`; `scope text NOT NULL` (`POST /workspaces` or `POST /workspaces/<uuid>/invites`, route
  plus workspace); `key text NOT NULL, 1–255 printable ASCII`; `request_hash bytea NOT NULL, 32
  bytes`; `result jsonb` (the use case output, null until the request finishes);
  `created_at timestamptz NOT NULL DEFAULT now()`; `expires_at timestamptz NOT NULL` (24 hours,
  CHECK under `created_at` + 24 h + 1 min); `uq_idempotency_keys__user_id__scope__key`; index
  `(expires_at)` for clean-up. RLS `own_idempotency_keys` ALL: `user_id = app.user_id`. Grants
  for `s4_app`: SELECT, INSERT (named columns), `UPDATE (result)`; no
  DELETE (clean-up runs as `s4_system`, step 43).
- Grants for `s4_app`: `workspaces` SELECT, INSERT (named columns), `UPDATE (updated_at)` only
  (settings arrive with PATCH). Decided 9 Dec 2026 at step 28: Postgres refuses `SELECT … FOR
  UPDATE` without UPDATE on at least one column, so `lockById` needs this one; it comes in its
  own migration `20261209000002_workspace_row_lock`; `memberships` SELECT, INSERT, `UPDATE (role, updated_at, version)`, DELETE;
  `invites` SELECT, INSERT (named columns; the database sets `created_at`), `UPDATE (accepted_at,
  accepted_by)`, DELETE. No TRUNCATE anywhere.
- `outbox_events` (Q15 = A): `tenant_isolation` INSERT for `s4_app`, plus
  `invite_acceptance_event` INSERT: `event_type = 'membership.added'` and `workspace_id` equals
  that of the invite with `token_hash = app.invite_token_hash` and `accepted_by = app.user_id`
  (the invite is marked accepted earlier in the same transaction) (Q8); no SELECT/UPDATE for `s4_app`; `system_jobs` for
  `s4_system` as in the doc.
- `down.sql` beside it.

Migration `prisma/migrations/<ts>_email_delivery/`:
- `email_outbox`: `next_attempt_at timestamptz NOT NULL DEFAULT now()` and index
  `(status, next_attempt_at)` (Q18; not in the doc); `payload_enc` nullable with
  `ck_email_outbox__payload` = `(status = 'queued') = (payload_enc IS NOT NULL)` (Q19);
  `ck_email_outbox__last_error` = one of the category codes.
- Login `s4_system` (created outside migrations, §3.8) gets: `SELECT` and
  `UPDATE (status, attempts, last_error, provider_message_id, sent_at, payload_enc,
  next_attempt_at)` on `email_outbox`, policy `email_delivery` `FOR SELECT, UPDATE TO s4_system
  USING (true)`; no INSERT, no DELETE, nothing on any other table (until Q22's clean-up grants).
- `s4_app` keeps no SELECT on `email_outbox` (it must never read a link back).
- `down.sql`.

### 3.6 Outbound adapters

| File | Class | Implements | Notes |
|---|---|---|---|
| `src/shared/infrastructure/email/email-payload-codec.ts` | `sealEmailPayload`, `openEmailPayload` | — | The format s4-sign-in Q15 decided (12-byte nonce ‖ ciphertext+tag, associated data `<row id>\|<template>`), through `packages/crypto` only; `open` returns null on any failure. Identity's outbox adapter is moved onto it (byte-for-byte test) |
| `src/modules/workspaces/infrastructure/prisma/prisma-workspaces-transaction.ts` | `PrismaWorkspacesTransaction` | `WorkspacesTransaction` | Uses `withUser`/`withWorkspace`; a new `setInviteTokenHash(tx, hash)` in `shared/infrastructure/prisma/rls-context.ts` (transaction-local, hex, bound parameter) |
| `…/prisma/repositories/prisma-workspace.repository.ts` | `PrismaWorkspaceRepository` | `WorkspaceRepository` | `lockById`: `SELECT id … FOR UPDATE`; slug unique violation → `VF_CONFLICT` without `cause` |
| `…/prisma/repositories/prisma-membership.repository.ts` | `PrismaMembershipRepository` | `MembershipRepository` | Replaces `NoMembershipsRepository` (deleted). `save` = `updateMany` on `(id, version)` |
| `…/prisma/repositories/prisma-invite.repository.ts` | `PrismaInviteRepository` | `InviteRepository` | Lock-then-read pattern of the refresh-token repository; open-invite unique violation → `VF_CONFLICT` |
| `…/prisma/repositories/prisma-member-profile.repository.ts` | `PrismaMemberProfileRepository` | `MemberProfileRepository` | `$queryRaw` tagged template over the definer function |
| `…/prisma/repositories/prisma-invite-email-outbox.repository.ts` | `PrismaInviteEmailOutboxRepository` | `InviteEmailOutboxRepository` | `createMany` (no RETURNING), payload through the codec |
| `…/prisma/repositories/prisma-config-change-outbox.repository.ts` | `PrismaConfigChangeOutboxRepository` | `ConfigChangeOutboxRepository` | Encodes `ConfigChanged` with the generated `@vetoflux/events` code; stores the message, not the envelope (the relay adds `produced_at`, `producer`, trace ids). Q15 |
| `…/prisma/mappers/workspace.mapper.ts`, `membership.mapper.ts`, `invite.mapper.ts` | | | A stored row that breaks a domain rule → plain Error (500) |
| `…/infrastructure/identity/identity-user-directory.ts` | `IdentityUserDirectory` | `UserDirectory` | Calls identity's `GetUserProfile` (imported from `identity/index.ts`) |
| `src/modules/email-delivery/infrastructure/prisma/prisma-email-delivery-transaction.ts` | `PrismaEmailDeliveryTransaction` | `EmailDeliveryTransaction` | One transaction per email, on the `s4_system` client |
| `…/prisma/repositories/prisma-outbound-email.repository.ts` | `PrismaOutboundEmailRepository` | `OutboundEmailRepository` | `SELECT … WHERE status = 'queued' AND next_attempt_at <= $now ORDER BY next_attempt_at, created_at LIMIT 1 FOR UPDATE SKIP LOCKED`; opens the payload with the codec |
| `…/infrastructure/smtp/smtp-email-sender.ts` | `SmtpEmailSender` (`nodemailer`, Q16 = A) | `EmailSender` | Mailpit locally, SES's SMTP endpoint in AWS; TLS required outside local; 10-second timeout per send; maps errors to `rejected` or `VF_DEPENDENCY_UNAVAILABLE` with no `cause` (the provider's text can hold the address) |

### 3.7 Inbound adapters and proposed wire shapes (Q13, Q24, Q25)

`src/shared/interface/http/decorators/current-workspace.decorator.ts` → `@CurrentWorkspace()`
reads the `request.workspaceId` the `WorkspaceAccessGuard` set; it throws `VF_INTERNAL` if
absent (a route without `{ws}` used it: a bug, never a default).

Controllers (`src/modules/workspaces/interface/http/controllers/`), explicit `@Inject()`, no
`@Public()` anywhere in this module:
- `workspaces.controller.ts` → `POST /workspaces`, `GET /workspaces`, `GET /workspaces/:ws`
  (`@RequireWorkspaceAction("read")`).
- `members.controller.ts` → `GET`, `PATCH :member_id`, `DELETE :member_id` under
  `/workspaces/:ws/members`.
- `invites.controller.ts` → `GET`, `POST`, `DELETE :invite_id` under `/workspaces/:ws/invites`.
- `invite-acceptance.controller.ts` → `POST /invites/accept` (signed in; no `{ws}`).
- `me.controller.ts` → `GET /me`.
- `src/modules/workspaces/interface/http/guards/membership-workspace-authorizer.ts` (moved from
  identity's `identity-workspace-authorizer.ts`).

Schemas (`schemas/`): `create-workspace.request.ts` `{ slug, name, time_zone? }`;
`page.request.ts` `{ limit?, cursor? }`; `list-invites.request.ts` `{ status: "open" }`;
`change-member-role.request.ts` `{ role, version }`; `create-invite.request.ts` `{ email, role }`;
`accept-invite.request.ts` `{ token }` (`@MaxLength(43)`); responses `workspace.response.ts`,
`workspace-page.response.ts`, `member.response.ts`, `invite.response.ts`,
`accept-invite.response.ts`, `me.response.ts`. Presenters (`presenters/`) list fields one by one.
Pagination: `interface/http/pagination/cursor.ts` (base64url of the last id; anything that does
not decode to a UUID is `VF_VALIDATION_FAILED`; no signature, since a forged cursor only moves
within rows RLS already allows).

Proposed bodies (Q25):
- Workspace: `{ id: "ws_…", slug, name, status, time_zone, fail_mode_write_tools,
  fail_mode_read_tools, audit_retention_class, daily_budget_micros, restore_llm_replies,
  config_version, created_at, version, my_role }`.
- Member: `{ id: "mem_…", user_id: "usr_…", email, display_name, role, version, joined_at }`
  (Q13: `{member_id}` is the membership's public id, `mem_` + dashed UUID).
- Invite: `{ id: "inv_…", email, role, expires_at, expired, created_at, created_by: "usr_…" }`.
  Never a token or link.
- Accept: `{ workspace_id: "ws_…", role }`. `/me`: `{ user, workspaces: [{ id, slug, name, role }] }`.
- Invite email link: `{DASHBOARD_ORIGIN}/invite#token=…` (recommended, Q7), payload
  `{ invite_url, workspace_name, inviter_name, role, link_expires_at }`.

`src/modules/email-delivery/interface/jobs/deliver-queued-emails.job.ts` → `DeliverQueuedEmailsJob`:
a loop that calls the use case, sleeps `EMAIL_POLL_INTERVAL_MS` when nothing was due, never runs
two batches at once in one process, logs one line per batch with counts and row ids only, and on
shutdown stops claiming and waits for the email in flight (bounded by the send timeout).

### 3.8 Wiring

- `src/modules/workspaces/workspaces.module.ts` → `WorkspacesModule` (imports `IdentityModule`
  for `GetUserProfile`; `Symbol` tokens in the file; `withOverrides({ memberships })` replaces
  identity's seam). `index.ts` exports the module, the use cases and the authorizer adapter.
- `src/app.module.ts` [HRZ]: imports `WorkspacesModule`; `WORKSPACE_AUTHORIZER` bound to
  `MembershipWorkspaceAuthorizer`; `AppOverrides.memberships` routes to `WorkspacesModule`.
- Worker process (Q17, recommended): `src/main-email-worker.ts` (bootstrap only) +
  `src/email-worker.module.ts` (`NestFactory.createApplicationContext`, no HTTP) +
  `src/modules/email-delivery/email-delivery.module.ts`. Its own config schema
  `src/shared/infrastructure/config/email-worker-config.ts`: `EMAIL_WORKER_DATABASE_URL`
  (secret, the `s4_system` login), `EMAIL_PAYLOAD_KEY` (same key as the API, same strict check),
  `DASHBOARD_ORIGIN`, `EMAIL_FROM`, the Q16 sender settings, `EMAIL_POLL_INTERVAL_MS` (default
  2,000), `EMAIL_BATCH_SIZE` (default 10), `LOG_LEVEL`. It holds none of the API's other secrets.
  Startup runs `checkDatabaseRole` on its login. Script `start:email-worker` in package.json.
- `docker/postgres/init/02-s4-logins.sh`: `s4_system` with CONNECT only, password
  `S4_SYSTEM_PASSWORD` (compose env, `.env.example`). Recreate the local data volume.
  `test/integration/global-setup.ts`: `{ name: "s4_system", kind: "app" }` (testkit needs no
  change). Week 5 Terraform must create it the same way (timeline note).

### 3.9 `Idempotency-Key` (Q26, new; needs your review)

api.md: "Retries on POST are safe with an `Idempotency-Key` header: repeating it returns the first
result." This task supports it on `POST /workspaces` and `POST /workspaces/{ws}/invites` only.

- **Header.** Optional. 1–255 printable ASCII characters; anything else is 400
  `VF_VALIDATION_FAILED`. It is not a secret, but it is never logged (a client may put anything in
  it).
- **Scope.** A key belongs to one user and one route (with the workspace for invites): the same key
  on another route, or from another user, is a different key. RLS keeps users apart.
- **Request hash.** SHA-256 (`sha256` from `packages/crypto`) of the validated body, serialised
  with sorted keys, so field order does not matter.
- **Flow.** Inside the use case's transaction, before any other write: `claim()` inserts the key
  row (`ON CONFLICT DO NOTHING`, then reads it `FOR UPDATE`). A concurrent request with the same
  key waits on the unique index until the first one commits or rolls back.
  - New key → the use case runs; `complete()` stores the use case output in the same
    transaction; commit.
  - Same key, same hash, completed → the stored output is returned (the controller answers 201
    again, as the first time); nothing else runs.
  - Same key, **different** hash → 409 `VF_CONFLICT` ("Idempotency-Key was used with a different
    request"); nothing runs.
  - The first request failed → its transaction rolled back, so the key row is gone too and a
    retry runs again. Errors are never stored or replayed.
- **What is stored.** The use case's output as plain JSON (so these two use cases return plain
  result objects, not entities): a workspace with the caller's role, or an invite (email, role,
  ids; never a token). Kept 24 hours, then deleted by the clean-up job (step 43).
- **Layers.** `IdempotencyKeyRepository` is a workspaces port (the only module using it now); the
  controller reads and validates the header, hashes the validated body and passes
  `idempotency?: { key, requestHash }` to the use case; first call and replay go through the same
  presenter, so they answer the same body. No HTTP detail is stored.
- **Not in this task:** keys on other POSTs (each later task adds its own), and a shared module for
  them (if a second module needs keys, the port and table move to `shared/` then).

## 4. Data flows (security-relevant)

**Create workspace.** `POST /workspaces { slug, name, time_zone }` → validate → new id →
`asNewWorkspace(id, me)`: insert workspace (`workspace_creation`), insert owner membership
(`owner_at_creation`), event → 201 `{ …, my_role: "owner" }`. A taken slug fails on the unique
index (visible to the index even under RLS) → 409.

**Invite.** Guard: `manage_members` in `{ws}` → `CreateInvite` in `asWorkspace` → one
transaction holds the invite row (hash only), the encrypted outbox row and the event. The API
answers 201 with no token. The worker later sends `{DASHBOARD_ORIGIN}/invite#token=…`.

**Accept.** The invitee opens the link → P03 reads the token from the fragment and removes it →
if not signed in, signs in or signs up first (Q6) → `POST /invites/accept { token }` with the
access token. `asInviteToken(me, hash)` sees only that invite. The membership insert passes only
the `invite_acceptance` policy (token, workspace, role, email all checked by the database), then
the invite is marked accepted. A second accept sees an accepted invite → refused.

**Deliver.** Worker (own process, `s4_system`) → one transaction: claim one due row with `SKIP
LOCKED` → decrypt → compose → send (10 s timeout) → `sent` + clear payload, or retry/fail → commit.
A crash after the provider accepted but before commit leaves the row queued, so it is sent again
(at least once); the row id is the `Message-ID`, so receiving systems can drop the duplicate.

## 5. Step list (one commit each)

Commit format: `<area>: <what> (spec: s4-workspaces)`. Order: docs and prerequisites → domain →
use cases with fakes and failing tests → contracts → outbound adapters → inbound adapters →
wiring. **[DEP]** = a dependency needing approval first. A step that depends on an open question
names it; answer it before starting that step.

Prerequisites
1. **docs: settle the plan docs** (after the open questions are answered): db doc (RLS table,
   definer function, `next_attempt_at`, `payload_enc`, `s4_system` on `email_outbox`), api.md (id
   prefixes, accept errors), uiux.md (P03 link form), conventions.md §3.3 if Q2 = B.
2. **errors: `VF_LAST_OWNER` (409) and `VF_INVITE_EXPIRED` (410)**, with catalog tests.
3. **shared: move shared value objects and system adapters** (Q2) [HRZ: identity]. `EmailAddress`,
   `TokenHash`, `UserId` → `src/shared/domain/value-objects/`; `SystemClock`, `UuidV7IdGenerator`
   → `shared/infrastructure/system/`; `RandomOpaqueTokenFactory` → `shared/infrastructure/crypto/`;
   `prisma-unique-violation.ts` → `shared/infrastructure/prisma/`; common fakes →
   `test/fakes/shared/services/`. Moves only; every existing test passes unchanged.
4. **workspaces: move authorization out of identity** (Q1) [HRZ: identity, app.module.ts,
   app-overrides.ts]. New `src/modules/workspaces/` with the moved `Role`, `WorkspaceAction`,
   `RolePermissions`, `MembershipRepository`, `AuthorizeWorkspaceAction`, the guard adapter,
   `NoMembershipsRepository` and the fake; `WorkspacesModule` + `index.ts`; `app.module.ts` binds
   `WORKSPACE_AUTHORIZER` to it; the `memberships` override moves. Tests moved, not changed; the
   sign-in e2e suite passes.
5. **identity: `GetUserProfile`** [HRZ: identity]. Failing tests first; exported from `index.ts`.

Domain (workspaces)
6. **workspaces: value objects**: `WorkspaceId`, `WorkspaceSlug`, `WorkspaceName`, `TimeZone`,
   `InviteRole`, `InviteId`, `MembershipId`, tests first.
7. **workspaces: `Workspace` and `Membership` entities**. `Membership.fromInvite` and its test
   (§8 item 14) move to step 9, which brings `Invite`.
8. **workspaces: `OwnershipRules`** (Q4), a test per cell.
9. **workspaces: `Invite` entity**, tests first (expiry, single accept, email match, cancel),
   and `Membership.fromInvite`.

Domain (email delivery)
10. **email-delivery: `EmailTemplate`, `EmailPayload`, `OutboundEmail`, `RetryPolicy`** (Q18, Q20).
11. **email-delivery: `EmailComposer`** (Q21), plain-text templates.

Use cases (ports, fakes and failing tests first, via `/new-use-case`)
12. **workspaces: `CreateWorkspace`** + `WorkspacesTransaction`, `WorkspaceRepository`,
    `ConfigChangeOutboxRepository` (Q15), `IdempotencyKeyRepository` (Q26) and their fakes.
13. **workspaces: `ListMyWorkspaces` and `GetWorkspace`** (Q24).
14. **workspaces: `GetCurrentUser`** + `UserDirectory` port and fake.
15. **workspaces: `AuthorizeWorkspaceAction` denies inactive workspaces** (Q14).
16. **workspaces: `ListMembers`** + `MemberProfileRepository` port and fake.
17. **workspaces: `ChangeMemberRole`**.
18. **workspaces: `RemoveMember`**.
19. **workspaces: `CreateInvite`** + `InviteRepository`, `InviteEmailOutboxRepository`,
    `OpaqueTokenFactory` (Q10, Q11), with `Idempotency-Key` replay (Q26).
20. **workspaces: `ListInvites`**.
21. **workspaces: `CancelInvite`**.
22. **workspaces: `AcceptInvite`** (Q5, Q8, Q9).
23. **email-delivery: `DeliverQueuedEmails`** + its ports and fakes (`recording-email-sender.ts`,
    a sender that fails on demand).

Contracts
24. **events: `ConfigChanged` proto** [HRZ: *.proto] (only if Q15 = in). New
    `packages/events/proto/vetoflux/events/v1/config_changed.proto`, the envelope's payload
    `oneof` from field 20; `pnpm turbo run generate`; a round-trip test.

Outbound adapters
25. **prisma: workspaces migration** [HRZ: migrations]. §3.5 first migration, `down.sql`;
    includes `idempotency_keys` and the two definer functions (Q11, Q12, Q26);
    `test/integration/migrations/workspaces-rls.int.test.ts` written first.
26. **prisma: email-delivery migration and the `s4_system` login** [HRZ: migrations]. §3.5 second
    migration; `docker/postgres/init/02-s4-logins.sh`, `docker-compose.yml`, `.env.example`,
    integration `global-setup.ts`; `test/integration/migrations/email-delivery-rls.int.test.ts`
    first.
27. **shared: email payload codec** [HRZ: identity]. Identity's outbox adapter moved onto it; a
    test that the old and new code give rows that open with the same key and associated data.
28. **workspaces: Prisma workspace and membership repositories**, mappers,
    `setInviteTokenHash`, Prisma idempotency-key repository (Q26), the row-lock grant migration
    [HRZ: migrations]; integration tests
    (cross-tenant, version conflict, owner-count race, two requests with one key).
29. **workspaces: Prisma invite repository, invite email outbox, member profiles**; integration
    tests (concurrent accepts, open-invite race, encrypted payload).
30. **workspaces: Prisma config-change outbox and `PrismaWorkspacesTransaction`** (the transaction
    moved here from step 28: it needs every repository) [HRZ: package.json, lockfile] (Q15; adds
    `@vetoflux/events` as a workspace dependency).
31. **workspaces: `IdentityUserDirectory`**, unit test over a real `GetUserProfile` with identity
    fakes.
32. **email-delivery: Prisma outbound-email repository and transaction**; integration tests
    (two workers never claim one row, payload cleared, `s4_app` still cannot read).
33. **email-delivery: `SmtpEmailSender`** [DEP: `nodemailer`] [HRZ: package.json, lockfile,
    `docker-compose.yml` for Mailpit] (Q16 = A); tested against a local fake SMTP server, never a
    real provider.

Inbound adapters
34. **shared: `@CurrentWorkspace()`** [HRZ: shared/interface/http]. Tests first.
35. **workspaces: workspaces controller**, schemas, presenters, cursor, the `Idempotency-Key`
    header schema and request hash (Q26); Nest testing-module tests.
36. **workspaces: members controller**.
37. **workspaces: invites controller and invite-acceptance controller** (`Idempotency-Key` on
    create invite).
38. **workspaces: me controller**.
39. **email-delivery: `DeliverQueuedEmailsJob`** (poll loop, shutdown); unit tests with fake timers.

Wiring
40. **workspaces: module wiring and config** (`invitePath`, limits).
41. **app: bind and import `WorkspacesModule`, e2e suites** [HRZ: app.module.ts, app-overrides.ts].
    `test/e2e/workspaces.e2e.test.ts`, `test/e2e/invites.e2e.test.ts`; the foundation's pinned
    public-route list is unchanged (no new public route).
42. **email worker: `main-email-worker.ts`, `email-worker.module.ts`, `email-worker-config.ts`,
    `start:email-worker` script** [HRZ: startup check, package.json];
    `test/e2e/email-worker.e2e.test.ts` (sign-up and invite emails delivered to the fake sender;
    log scan).
43. **Clean-up jobs** (Q22 = in) [HRZ: migrations, identity]: `s4_system` DELETE grants and
    policies for `signup_requests` (90 days), `invites` (30 days after expiry or acceptance),
    `email_outbox` (30 days after `sent` or `failed`) and `idempotency_keys` (after
    `expires_at`, Q26); use cases and job; integration tests.
44. Not a commit: `/review`, `/ship-check`, CURRENT.md, one PR (Q23).

## 6. Threat notes

| What an attacker or a buggy agent could do | Defence |
|---|---|
| Read or change another workspace's members or invites (IDOR via `{ws}` or `{member_id}`) | Guard checks membership per request; every query runs in `asWorkspace` with `app.workspace_id`; `FORCE ROW LEVEL SECURITY`; repository methods take `workspaceId`; a cross-tenant test per endpoint |
| An admin makes themselves owner, or removes the owners | `OwnershipRules` (Q4): only an owner grants or removes the owner role; last-owner check under a row lock on the workspace |
| Two admins demote the last two owners at once | Both lock the workspace row; the second sees one owner and gets `VF_LAST_OWNER` (integration race test) |
| Get the owner role through an invite | `InviteRole` refuses `owner`; `ck_invites__role`; the `invite_acceptance` policy copies the role from the invite row, never from input |
| Accept an invite meant for someone else (forwarded or leaked link) | Accept requires sign-in and the account's email equal to the invited email (Q5), checked in the entity and again by the database policy |
| Guess or replay an invite token | 256-bit random token, SHA-256 stored, single use (row lock + `accepted_at`), 7-day expiry in code and in a CHECK |
| Leak the token through URLs, logs or `Referer` | Token in the fragment (Q7), POST body only to the API, never in a response, log or event; the request log has route patterns only |
| Timing attack on the token | Lookups are by SHA-256 of the token through a unique index, so response time depends on a hash the attacker cannot steer, not on the stored secret. No in-memory comparison of secrets exists in these paths, so `SecretComparer` is not used (Q28: a redundant one would compare two values the attacker already controls) |
| Read a queued invite link through an app bug | `s4_app` has INSERT only on `email_outbox`; only the worker's login can SELECT; payload AES-256-GCM-encrypted with row-bound associated data; cleared once sent |
| Use Vetoflux to send phishing (invite spam to any address, a workspace named "Reset your bank password at …") | Per-workspace invite limit and per-user workspace cap (Q11); plain-text emails; names cut and stripped of line breaks; the only link in an invite email is built from `DASHBOARD_ORIGIN` and checked again by `EmailPayload` |
| Header injection in emails | Subject lines built only from fixed text and validated names with line breaks removed; addresses are bare mailboxes (`EmailAddress`) |
| Learn which emails have Vetoflux accounts through invites | Creating an invite answers the same for a person with or without an account; only "already a member of this workspace" differs, which the admin can already see |
| Enumerate slugs | 409 on a taken slug reveals that a slug exists (api.md accepts it); slugs carry no secrets |
| Worker logs leak data | Logs carry row id, template, attempt, outcome category only; `EmailPayload` prints `[redacted]`; `last_error` is a category code; the log scan e2e covers the worker |
| A compromised API process reads every pending link | The API process has no `s4_system` credentials (separate process and config, Q17) |
| Double send after a crash | At least once, documented; `Message-ID` = row id; a row is claimed by one worker at a time (`SKIP LOCKED`) |
| Sending a dead link (expired sign-up link retried hours later) | `link_expires_at` in the payload; the worker marks it `failed` (`link_expired`) instead (Q20) |
| Removed member keeps access | Roles are never cached or put in tokens; removal takes effect on the next request. The member's open invites are cancelled on removal, or on a demotion below `manage_members`, so an invite to their own second address cannot bring them back (review, 10 Dec 2026) |
| Mass assignment (`role: "owner"`, `status`, `created_by` in a body) | Pipe forbids unknown fields; use case inputs list fields one by one; column-level grants |
| Read another user's stored result by reusing their `Idempotency-Key` | Keys are scoped by user and route, `own_idempotency_keys` RLS, and a different body with the same key is 409, never a replay (Q26) |
| A coding agent weakens an RLS policy or a test | Migrations are a review zone; RLS tests are written first; CLAUDE.md rule 5 |

## 7. Failure behaviour (fail closed)

General failures follow `s4-foundation.md` §7.

| Situation | Behaviour |
|---|---|
| Membership lookup fails or times out | Guard denies with 403 `VF_FORBIDDEN` (existing behaviour); never allowed |
| Workspace suspended or archived | Every `{ws}` route denies (Q14) |
| Postgres down during any write | 503 `VF_DEPENDENCY_UNAVAILABLE`; transaction rolled back: no workspace without its owner, no invite without its email row, no membership without the accepted invite, no change without its event |
| Outbox insert fails during an invite | Whole transaction rolls back; 5xx; nothing half-created |
| Malformed `ws_`, `mem_`, `inv_` id or cursor | 404 for path ids (foundation rule), 400 `VF_VALIDATION_FAILED` for a cursor or body |
| Stale `version` on PATCH | 409 `VF_VERSION_CONFLICT`, nothing changed |
| Invite token empty, unknown, used, cancelled | 400 `VF_TOKEN_INVALID` (Q9), nothing written |
| Invite expired | 410 `VF_INVITE_EXPIRED`, nothing written |
| Worker: payload cannot be decrypted | Row `failed` (`payload_unreadable`), never sent, never retried |
| Worker: provider timeout (10 s), network error, 5xx | Row stays `queued`, `attempts` + 1, `next_attempt_at` per `RetryPolicy`; `failed` after the last attempt |
| Worker: provider rejects the address | Row `failed` (`provider_rejected`), no retry |
| Worker: database down | Loop logs and backs off; nothing is sent without a claimed, locked row |
| Worker: config invalid or login can bypass RLS | Process exits 1 before polling (`loadConfig`, `checkDatabaseRole`) |
| Worker: shutdown signal | Stops claiming; the email in flight finishes or its transaction rolls back (then it is sent again later) |

## 8. Test list (unhappy paths first)

### Domain
1. `WorkspaceSlug rejects "ab", 41 characters, upper case, "_", spaces, and accepts "acme-prod"`
2. `WorkspaceName rejects empty, 101 characters and control characters`
3. `TimeZone rejects "Mars/Olympus" and "", accepts "UTC" and "Asia/Kolkata"`
4. `InviteRole refuses owner`
5. `OwnershipRules refuses demoting the last owner with VF_LAST_OWNER`
6. `OwnershipRules refuses removing the last owner, also when the owner removes themselves`
7. `OwnershipRules refuses an admin granting, removing or demoting the owner role` (Q4)
8. `OwnershipRules allows an owner to demote another owner while one owner remains`
9. `Invite expires 7 days after issue; accept at exactly expires_at fails with VF_INVITE_EXPIRED`
10. `Invite accept by a user whose email differs fails with VF_FORBIDDEN and the message does not contain the invited email`
11. `Invite accept compares emails ignoring case`
12. `Invite cannot be accepted twice`
13. `Invite.assertCancellable fails with VF_CONFLICT once accepted`
14. `Membership.fromInvite takes role and invited_by from the invite`
15. `EmailPayload never shows a link in String(), JSON.stringify or template strings`
16. `EmailPayload refuses a link outside the dashboard origin`
17. `RetryPolicy gives the agreed delays and null after the last attempt` (Q18)
18. `EmailComposer strips line breaks from names and puts no HTML in the body`

### Use cases (unit, fakes)
CreateWorkspace
1. `rejects an invalid slug, name or time zone before any write`
2. `fails with VF_CONFLICT when the slug is taken, and writes nothing`
3. `fails with VF_RATE_LIMITED past the per-user workspace cap` (Q11)
4. `creates the workspace, the owner membership and the event in one transaction`
5. `with a repeated Idempotency-Key and the same body returns the first result and writes nothing` (Q26)
6. `with a repeated Idempotency-Key and a different body fails with VF_CONFLICT and writes nothing` (Q26)
7. `a failed request leaves no key behind, so a retry runs again` (Q26)

AuthorizeWorkspaceAction (moved tests, plus)
1. `denies a member of a suspended or archived workspace` (Q14)

ListMyWorkspaces / GetWorkspace / GetCurrentUser
1. `rejects a cursor that is not a workspace id`
2. `lists only workspaces the caller is a member of`
3. `pages by id with next_cursor null on the last page`
4. `GetCurrentUser fails with VF_UNAUTHENTICATED when the user row is gone`

ListMembers
1. `lists members of this workspace only`

ChangeMemberRole
1. `fails with VF_NOT_FOUND for a membership id of another workspace or none` (Q13)
2. `fails with VF_LAST_OWNER when demoting the only owner, and changes nothing`
3. `fails with VF_FORBIDDEN when an admin touches the owner role` (Q4)
4. `fails with VF_VERSION_CONFLICT on a stale version`
5. `changes the role and records membership.role_changed with field names only`

RemoveMember
1. `fails with VF_NOT_FOUND for a non-member`
2. `fails with VF_LAST_OWNER for the only owner`
3. `removes the membership and records membership.removed`

CreateInvite
1. `rejects role owner and a malformed email before any write`
2. `fails with VF_CONFLICT when an unexpired open invite exists`
3. `fails with VF_CONFLICT when the email is already a member`
4. `fails with VF_RATE_LIMITED past the per-workspace limit` (Q11)
5. `replaces an expired open invite` (Q10)
6. `writes nothing when the outbox insert fails`
7. `stores only the token hash, queues the link with the token in the fragment, and returns no token`
8. `the event and the result contain no email address or token`
9. `the rate limit counts invites that were cancelled` (Q11)
10. `with a repeated Idempotency-Key returns the first invite, queues no second email` (Q26)

CancelInvite
1. `fails with VF_NOT_FOUND for an invite of another workspace`
2. `fails with VF_CONFLICT for an accepted invite`
3. `deletes the invite and records the event`

AcceptInvite
1. `fails with VF_TOKEN_INVALID for an empty, unknown, used or cancelled token, and writes nothing`
2. `fails with VF_INVITE_EXPIRED for an expired invite, and writes nothing`
3. `fails with VF_FORBIDDEN when the signed-in email differs, and leaves the invite usable` (Q5)
4. `fails with VF_TOKEN_INVALID when the workspace is not active`
5. `when already a member: marks the invite accepted, returns the existing role, adds no membership and records no event` (Q9)
6. `adds the membership with the invite's role, marks the invite accepted, records the event`
7. `a second accept with the same token fails`

DeliverQueuedEmails
1. `marks an unreadable payload failed and never calls the sender`
2. `marks an expired link failed (link_expired) and never calls the sender` (Q20)
3. `on a sender timeout keeps the row queued, increments attempts and sets next_attempt_at`
4. `marks the row failed after the last attempt`
5. `marks a rejected address failed without retry`
6. `stores a category code in last_error, never the sender's message`
7. `on success marks sent, stores the provider id and clears the payload`
8. `uses the row id as the message id`
9. `stops when nothing is due`

### Integration (`test/integration/`, real Postgres)
1. `workspaces RLS: with workspace A's context, s4_app cannot read, update or delete B's workspace, memberships or invites`
2. `workspaces RLS: without app.workspace_id and app.user_id nothing is visible`
3. `memberships: s4_app cannot insert a membership under tenant context alone (no owner_at_creation or invite_acceptance match)`
4. `memberships: owner_at_creation refuses a second owner row and an owner for another user`
5. `memberships: invite_acceptance refuses a wrong role, a wrong workspace, an expired or accepted invite, and another email`
6. `invites: s4_app can update only accepted_at/accepted_by, cannot write created_at, and own_invite shows only the hashed token's row`
7. `invites: the open-invite unique index allows a new invite after acceptance`
8. `workspaces_member_profiles returns rows only for a member in its own workspace context, and only profile columns; PUBLIC cannot execute it`
9. `two concurrent demotions of the last two owners: one succeeds, one VF_LAST_OWNER`
10. `two concurrent accepts of one invite: one 200, one VF_TOKEN_INVALID`
11. `two concurrent invites for one email: one succeeds, one VF_CONFLICT`
12. `email outbox: s4_app can queue an invite only for its own workspace context, still cannot SELECT, UPDATE or DELETE`
13. `email outbox: s4_system can read and update but cannot insert or delete, and cannot touch any other table`
14. `email outbox: a queued row must have a payload; a sent or failed row must not` (Q19)
15. `email outbox: payload_enc of an invite row does not contain the token or link, and opens only with the row's associated data`
16. `two workers polling together never claim the same row`
17. `payload codec: identity's rows still open after the move to the shared codec`
18. `config-change outbox: the stored payload decodes to ConfigChanged with the right type and no email` (Q15)
19. `email sender: a slow fake SMTP server times out after 10 s and maps to VF_DEPENDENCY_UNAVAILABLE without the server's text` (Q16)
20. `workspaces_invite_emails_since counts only its own workspace's invite rows and raises outside that workspace context` (Q11)
21. `idempotency_keys: a user cannot see another user's keys; two concurrent requests with one key run the use case once` (Q26)

### Interface and e2e
1. `every new {ws} route returns 403 for a member of another workspace` (cross-tenant, one per route)
2. `every new route returns 401 without an access token` (none is public)
3. `viewer gets 403 on invite, change role, remove member and list invites`
4. `PATCH member with role owner by an admin returns 403` (Q4)
5. `create invite with role owner returns 400 VF_VALIDATION_FAILED`
6. `create invite response contains no token, link or hash`
7. `accept with a token for another email returns 403 and the invite still works for the right user`
8. `a removed member's next request is 403`
9. `malformed ws_, mem_, inv_ ids return 404 (a usr_ id in the member path is malformed too); a bad cursor returns 400`
10. `happy path: create workspace → invite → worker sends to the fake sender → invitee signs in → accept → sees the workspace in /me and GET /workspaces`
11. `sign-up email from s4-sign-in is now delivered by the worker`
12. `log scan: after the happy path and the worker run, no log line contains a token, a link, an email address or a cookie`
13. `the worker refuses to start with the s4_app login (it can read nothing) or a BYPASSRLS login`
14. `an Idempotency-Key over 255 characters or with control characters returns 400` (Q26)

## 9. New dependencies (each needs approval)

| Dependency | Where | Why | Maintenance (check release dates before approving) |
|---|---|---|---|
| `@vetoflux/events` (workspace package) | control-plane | Encode `ConfigChanged` (only if Q15 = in) | Ours; pulls `@bufbuild/protobuf` 2.17.0, already in the lockfile |
| Q16 = A (chosen): `nodemailer` + a Mailpit image in compose | control-plane, `docker-compose.yml` | SMTP sender; SES offers SMTP too | nodemailer: one maintainer, long-lived, no runtime dependencies. Mailpit: active; pin by digest like the other images |
| `pg-boss` (named in the HLD for S4 jobs) | not proposed now | The doc's `SKIP LOCKED` loop needs no job library; pg-boss creates its own tables, which the worker login would then own, and `checkDatabaseRole` refuses a login that owns tables (Q17) | — |

## 10. Verification per step
- Every step: `pnpm turbo run typecheck lint test --filter=@vetoflux/control-plane` (and any
  touched package), `pnpm depcruise`; paste the result.
- Steps 25–33, 41–43: also `test:integration` with Docker running.
- Negative checks by hand, never committed: drop the `invite_acceptance` email clause and test 5
  fails; remove the workspace row lock and race test 9 fails; remove `SKIP LOCKED` and test 16
  fails; bind `NoMembershipsRepository` back and e2e 10 fails; log the payload object and the log
  scan still passes only because it prints `[redacted]`.

## 11. Things this spec decided (correct them if wrong)
- A new migration, never an edit of the applied identity migration.
- Cancel invite is a hard delete (no `cancelled_at` in the doc; conventions allow deleting invites).
- `active_policy_version_id` is created without its FK; the policies task adds it.
- Use cases are grouped in `use-cases/{workspaces,members,invites}/` (more than ten files).
- `ConfigChanged` is stored without its envelope; the relay builds the envelope (Q15).
- Roles are read per request, never cached, never in the access token.
- `config_version` in membership events is 0 until config publishing exists (Day 5).
- `status=open` lists unaccepted invites, expired ones included with `expired: true`.

## 12. Open questions

1. **Decided (9 Dec 2026): (A): workspaces owns memberships, authorization and `GET /me`.** **Who owns memberships and authorization?** (A, recommended) Move `Role`, `WorkspaceAction`,
   `RolePermissions`, `MembershipRepository`, `AuthorizeWorkspaceAction` and the guard adapter to
   the new workspaces module, which also serves `GET /me`; dependency direction workspaces →
   identity only. (B) Keep them in identity and let identity's Prisma adapter read `memberships`,
   a table of another module (against conventions §3.3).
2. **Decided (9 Dec 2026): (B): `src/shared/domain/value-objects/`; the system adapters and the unique-violation helper move to `shared/infrastructure/` too.** **Shared value objects and adapters across modules.** `EmailAddress`, `TokenHash`, `UserId` are
   needed by identity and workspaces. (A) Copy them, with a shared test table so they cannot drift.
   (B, recommended) `src/shared/domain/value-objects/`, a narrow, written exception to "shared
   holds plumbing only". (C) Export them from `identity/index.ts` (it is meant to export use cases
   only). Also: move `SystemClock`, `UuidV7IdGenerator`, `RandomOpaqueTokenFactory` and the unique-
   violation helper to `shared/infrastructure/`?
3. **Decided (9 Dec 2026): yes, the eleven rows of §2.1 (plus `Idempotency-Key`, Q26).** **Endpoint scope.** In: the eleven rows of §2.1. Out: `PATCH /workspaces/{ws}`, archive, search,
   notifications, `PATCH /me`. Right?
4. **Decided (9 Dec 2026): as recommended.** **Owner-role rules** (api.md is silent). Recommended: only an owner may grant or take the owner
   role, or remove an owner; an admin may change and remove admins, approvers and viewers; any
   member may remove themselves (leave) unless they are the last owner. OK?
5. **Decided (9 Dec 2026): yes, must match; a mismatch is 403 and the invite stays usable.** **Accept requires the invited email?** Recommended yes: the signed-in account's email must equal
   the invite's (uiux "invited email fixed"); a mismatch is 403 and the invite stays usable.
6. **Decided (9 Dec 2026): (A), the normal sign-up, then back to the invite.** **Invitee without an account.** (A, recommended) P03 sends them through the normal email-first
   sign-up (or Google) and back to the invite: two emails, no new endpoint. (B) The invite token
   also proves the mailbox, so a new "accept and create account" endpoint creates the account
   directly (one email, but a second account-creation path to secure, not in api.md).
7. **Decided (9 Dec 2026): `/invite#token=…`; uiux.md updated.** **Invite link form.** uiux.md says `/invite/:token` (token in the path, so in CDN logs and
   `Referer`). Recommended: `/invite#token=…` like sign-up (E-Q8), with `replaceState`,
   `no-referrer`, no third-party scripts on P03. Update uiux.md?
8. **Decided (9 Dec 2026): (A), token-scoped RLS; the accept event row passes `outbox_events` RLS through an `invite_acceptance_event` policy (§3.5).** **RLS for accepting.** (A, recommended) A token-scoped mode like `signup_requests`:
   `app.invite_token_hash` + `own_invite`, and a membership INSERT policy that checks token,
   workspace, role, expiry and email in the database. (B) A SECURITY DEFINER lookup returning the
   workspace id, then an ordinary `withWorkspace` transaction for a not-yet-member (simpler; the
   checks live only in code). Also: how the accept event row passes `outbox_events` RLS in (A).
9. **Decided (9 Dec 2026): as recommended, except already a member: the invite is marked accepted and the answer is 200 with the existing role (unchanged, even if the invite named another role); no second membership.** **Accept error codes.** Recommended: unknown, used or cancelled → 400 `VF_TOKEN_INVALID`;
   expired → 410 `VF_INVITE_EXPIRED`; email mismatch → 403 `VF_FORBIDDEN`; already a member →
   409 `VF_CONFLICT` with the invite left open (or: mark it accepted and answer 200 with the
   existing role?).
10. **Decided (9 Dec 2026): as recommended.** **Re-inviting.** An expired unaccepted invite still holds the "one open invite per email" index.
    Recommended: creating a new invite deletes the expired one in the same transaction; an
    unexpired one gives 409 (api.md). Inviting an existing member gives 409. OK?
11. **Decided (9 Dec 2026): 20 invites per workspace per hour, 10 workspaces created per user; invites are counted from `email_outbox` through a SECURITY DEFINER function, so cancelled invites still count.** **Limits** (none in the docs, api.md lists rate limits as open). Proposed numbers, please pick:
    invites per workspace per hour (20?), workspaces a user may create (10?). Both give 429
    `VF_RATE_LIMITED`. Counting invites by `invites.created_at` misses cancelled (deleted) ones;
    count from the outbox instead (needs a definer count function, `s4_app` cannot read it)?
12. **Decided (9 Dec 2026): as recommended: `workspaces_member_profiles(ws)`.** **Member names and emails.** `users` is `own_identity`, so listing members cannot read other
    users. Recommended: a SECURITY DEFINER `workspaces_member_profiles(ws)` in the workspaces
    migration that returns profile columns only to a member in that workspace's context. It reads
    `users` from the workspaces side in SQL. OK, or another shape (an identity-owned function
    taking user ids)?
13. **Decided (9 Dec 2026): `{member_id}` is a membership id with a new `mem_` prefix; invites use `inv_`. Both use the dashed UUID, like `ws_`. Member bodies also carry the user's `usr_` id.** **Public ids.** `ws_` uses the dashed UUID (foundation §4.8), `usr_` the 32 hex digits without
    dashes (s4-sign-in Q14). Is `{member_id}` the member's `usr_` id (recommended) or a membership
    id with a new prefix? Invite ids: add `inv_` to api.md, and with or without dashes?
14. **Decided (9 Dec 2026): deny every `{ws}` route (fail closed), policies as in §3.5.** **`workspaces` RLS and status** (not in the doc). Proposed policies in §3.5. And should a
    suspended or archived workspace deny every `{ws}` route (recommended, fail closed), or allow
    reads?
15. **Decided (9 Dec 2026): (A), with the six event types proposed; events carry ids only.** **Audit events now?** (A, recommended) Create `outbox_events`, add the `ConfigChanged` proto
    [zone], and write one row per change in the same transaction; the Kafka relay is a later task
    (with the Kafka client dependency). (B) No events in this task. If A: event type names
    (proposed `workspace.created`, `membership.added`, `membership.role_changed`,
    `membership.removed`, `membership.invited`, `membership.invite_cancelled`; the doc lists only
    `membership.*` and `workspace.settings_changed`), and confirm events carry ids only, no email
    or display name (S5 keeps "no raw PII in the ledger").
16. **Decided (9 Dec 2026): (A), SMTP with `nodemailer`, Mailpit locally, SES's SMTP endpoint in AWS (dependency approval is still asked at step 33).** **Mail sender.** (A) SMTP with `nodemailer` + Mailpit locally, SES's SMTP endpoint in AWS (SMTP
    credentials are a secret). (B) SES API with `@aws-sdk/client-sesv2` now (IAM role in AWS, no
    static secret; local tests need a fake HTTP endpoint). (C) Port and fakes only; the real
    adapter at Week 5 Day 5 (then local Compose sends no mail). No recommendation is made on the
    dependency itself: your call on the trade-off.
17. **Decided (9 Dec 2026): as recommended: a separate process, `s4_system`, no pg-boss.** **Worker runtime.** Recommended: a separate process (`main-email-worker.ts`), its own login
    `s4_system`, its own config without the API's other secrets, and no pg-boss (the doc's `SKIP
    LOCKED` loop is enough; pg-boss's own tables would make the login a table owner, which
    `checkDatabaseRole` refuses). It needs one more Deployment in Week 5. OK?
18. **Decided (9 Dec 2026): add `next_attempt_at`; 8 attempts, 1 minute doubling (1, 2, 4 … 64 minutes, about 2 hours in all); `last_error` is a category code.** **Retries.** The doc has `attempts` and "Retries with backoff" but no column for when to retry.
    Add `next_attempt_at` (recommended) to the doc and the table? Schedule: how many attempts and
    which delays (for example 8 attempts, 1 min doubling to about 2 hours)? `last_error` as a fixed
    category code instead of free text?
19. **Decided (9 Dec 2026): nullable with the CHECK; cleared on `sent` and `failed`.** **`payload_enc` after sending** (open since s4-sign-in step 21: the doc says "clears", the
    column is NOT NULL). Recommended: make it nullable with a CHECK "queued ⇔ payload present", and
    clear it on `failed` too. Or keep NOT NULL and store empty bytes?
20. **Decided (9 Dec 2026): yes, `link_expires_at` in every payload.** **Dead links.** Put `link_expires_at` in every payload so the worker never sends an expired
    sign-up or invite link? It changes identity's sign-up payload (a zone).
21. **Decided (9 Dec 2026): plain text only; workspace and inviter names included, stripped and cut; `EMAIL_FROM` from config, required (startup fails without it).** **Email content.** Plain text only (recommended) or HTML? Include the user-chosen workspace name
    and inviter name in invite emails (X03 says so; they are a phishing vector), cut and stripped?
    `EMAIL_FROM` address and display name?
22. **Decided (9 Dec 2026): in this task (step 43); `email_outbox` rows deleted 30 days after `sent` or `failed`.** **Clean-up jobs.** s4-sign-in E-Q4 said `signup_requests` clean-up is "built with the Day 3
    outbox worker". In this task (step 43, with `invites` 30-day clean-up), or a follow-up? How
    long are `email_outbox` rows kept (the doc's retention table does not list them)?
23. **Decided (9 Dec 2026): one PR for the whole task, from `feat/s4-workspaces`.** **Branch and PRs.** New branch from `main` once the sign-in PR merges? One PR, or three
    (workspaces + members + authorizer move; invites; email worker)? About 44 commits.
24. **Decided (9 Dec 2026): as recommended, all three lists paginated.** **Pagination.** Keyset on the UUIDv7 id; `limit` default 50, max 100? Are members and invites
    lists paginated too (api.md's list rule says yes)?
25. **Decided (9 Dec 2026): §3.7 confirmed as the wire shapes (as changed by Q13).** **Wire shapes.** Bodies live in Postman, not `docs/plan/`. Confirm §3.7 or export the examples.
26. **Decided (9 Dec 2026): in scope now (the draft recommended leaving it out): optional `Idempotency-Key` on `POST /workspaces` and `POST …/invites`, stored in Postgres for 24 hours (§3.9).** **`Idempotency-Key`** on `POST /workspaces` and `POST …/invites`: still out of scope (foundation
    left it out)?
27. **Decided (9 Dec 2026): keep 403; api.md's example changed.** **Get workspace for a non-member** is 403 from the guard (s4-sign-in §11), while api.md's
    example error is 404 `VF_NOT_FOUND`. Keep 403?
28. **Decided (9 Dec 2026): leave it out (reason kept in §6).** **Constant-time compare for invite tokens.** Lookups are by SHA-256 through a unique index, so
    no secret is compared in memory (§6). Add a redundant `SecretComparer` check of the loaded hash
    anyway, or leave it out (recommended, it would compare two values the attacker already
    controls)?
