# S4 Control Plane — Postgres vf\_control

S4 is the source of truth for configuration: who belongs to which workspace, which agents exist, which tools they may call, and which rules apply. Every other service refers to IDs minted here.

## Access patterns

S4 is read far more than it is written, and none of its reads are on the agent's live path: the gateway reads S4's data from Redis, never from this database.

| # | Operation | Caller | R/W | Frequency | Latency target | Shapes |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Sign in: find user by email, check password, list workspaces | Dashboard | R | Per login | < 300 ms | `users.email` unique, `memberships(user_id)` |
| A2 | Check a request's role in a workspace | Every dashboard API call | R | Very high | < 5 ms (cached) | `memberships(workspace_id, user_id)` unique |
| A3 | List agents, upstreams, tools in a workspace | Dashboard | R | High | < 100 ms | `(workspace_id, archived_at)` on each |
| A4 | Create, rotate or revoke an agent key | Dashboard | W | Low | < 300 ms | `agent_keys`, then publish config |
| A5 | Add an upstream and store its credential | Dashboard | W | Low | < 1 s (includes KMS call) | `upstreams`, `upstream_credentials` |
| A6 | Sync tools from an upstream; compare fingerprints | Background job, S1 report | R/W | Per connect + on change | < 2 s | `tools(upstream_id, name)` unique, `tool_fingerprints` |
| A7 | Approve a changed tool | Dashboard | W | Rare | < 300 ms | `tool_fingerprints.status` |
| A8 | Edit a draft policy; validate rules via S2 | Dashboard | W | Medium | < 1 s | `policy_versions` (draft), `policy_rules` |
| A9 | Publish or roll back a policy version | Dashboard | W | Low | < 2 s | `workspaces.active_policy_version_id` |
| A10 | Fetch a compiled policy version | S2 (internal), cached | R | Once per version per S2 process | < 50 ms | `policy_versions` by id |
| A11 | Build and publish workspace config to Redis | After A4, A5, A7, A9 | R/W | Low | < 2 s end to end | `config_publications`, reads most tables |
| A12 | Relay admin changes to Kafka | Outbox relay | R/W | Continuous | < 1 s lag | `outbox_events(published_at)` |
| A13 | Show in-app notifications from `vf.alerts.v1` | Dashboard | R/W | Medium | < 100 ms | `notifications(workspace_id, user_id, read_at)` |
| A14 | Invite a teammate; accept by link | Dashboard | W | Low | < 300 ms | `invites.token_hash` unique |

## Entities and aggregates

`vf_control` has 22 tables in six aggregates (`model_prices` was added in Step 8). An aggregate is a group that changes together in one transaction; nothing outside it holds a lock on its rows.

| Aggregate | Tables | Root | Kind (see Conventions) | Tenant-owned |
| --- | --- | --- | --- | --- |
| Identity | `users`, `user_external_logins`, `refresh_tokens` | `users` | Mutable | No (a person can join several workspaces) |
| Workspace | `workspaces`, `memberships`, `invites` | `workspaces` | Mutable | Yes, except `workspaces` is the tenant itself |
| Agent | `agents`, `agent_keys`, `agent_grants` | `agents` | Mutable; keys never edited after revoke | Yes |
| Upstream | `upstreams`, `upstream_credentials`, `tools`, `tool_fingerprints` | `upstreams` | Mutable; credentials and fingerprints versioned | Yes |
| Policy | `policy_versions`, `policy_rules`, `rule_templates` | `policy_versions` | Versioned (published versions never change) | Yes, except `rule_templates` (global) |
| Publishing | `config_publications`, `outbox_events`, `notifications` | each its own | Append-only, except `notifications.read_at` | Yes |

**Decisions in this model**

- **One policy per workspace in v1.** Rules target agents and tools inside their expressions (`agent.name == "support-bot" && tool.name == "stripe_refund"`), so there is no separate policy-per-agent table. The workspace points to its active published version.
- **Rules are rows, not one JSON blob,** so an audit event can name the exact rule that fired (`rule_key = "refund-over-1000"`) and the dashboard can show per-rule history.
- **Users are global, roles are per workspace.** `memberships` joins them and carries the role.
- **Approver rules live in S3,** not here; S3 reads roles from S4's published config.

## Tables: identity and workspaces

S4's own auth module (NestJS) reads and writes `users` directly with these column names, so the schema follows the shared conventions. Passwords are hashed with Argon2id; access tokens are JWTs signed with `jose`; Google sign-in uses OpenID Connect through `openid-client`.

**`users`** (global)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `email` | `citext` | NOT NULL, `uq_users__email` | Login name |
| `email_verified_at` | `timestamptz` | NOT NULL | When the email was proven: at Complete sign-up, or at creation for Google. Every account is verified from the moment it exists (changed 9 Dec 2026) |
| `display_name` | `text` | NOT NULL, 1–100 chars |  |
| `password_hash` | `text` |  | Null for Google-only accounts; Argon2id encoded string (algorithm, parameters, salt and hash in one value) |
| `security_stamp` | `text` | NOT NULL | Changes on password reset; invalidates sessions |
| `has_mfa` | `boolean` | NOT NULL DEFAULT false |  |
| `totp_secret_enc` | `bytea` |  | Envelope-encrypted TOTP secret |
| `failed_login_count` | `integer` | NOT NULL DEFAULT 0, ≥ 0 | Lockout after 5 |
| `locked_until` | `timestamptz` |  |  |
| `last_login_at` | `timestamptz` |  |  |
| `created_at`, `updated_at`, `version` | standard |  |  |

**`user_external_logins`** (global)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `user_id` | `uuid` | NOT NULL, FK → `users` ON DELETE CASCADE |  |
| `provider` | `text` | NOT NULL, CHECK in (`google`) | More providers later |
| `provider_user_id` | `text` | NOT NULL | The provider's stable ID |
| `created_at` | standard |  |  |
|  |  | `uq_user_external_logins__provider__provider_user_id` | One Google account maps to one user |
|  |  | `uq_user_external_logins__user_id__provider` | One login per provider for each user (decided 8 Dec 2026, s4-sign-in step 25) |

**`refresh_tokens`** (global)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `user_id` | `uuid` | NOT NULL, FK → `users` ON DELETE CASCADE |  |
| `token_hash` | `bytea` | NOT NULL, unique | SHA-256 of the token; the token itself is only in the cookie |
| `family_id` | `uuid` | NOT NULL | All tokens from one sign-in share it |
| `replaced_by_id` | `uuid` | FK → `refresh_tokens` | Set when rotated |
| `expires_at` | `timestamptz` | NOT NULL | 14 days |
| `revoked_at` | `timestamptz` |  |  |
| `ip` | `inet` |  | Kept 90 days |
| `user_agent` | `text` | ≤ 500 chars |  |
| `created_at` | standard |  |  |

Reuse detection: if a token that was already rotated is presented again, every token in its `family_id` is revoked. That is the sign a token was stolen.

**`workspaces`** (the tenant itself)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK | This is the `workspace_id` everywhere |
| `slug` | `text` | NOT NULL, unique, CHECK `^[a-z0-9-]{3,40}$` | Used in URLs |
| `name` | `text` | NOT NULL, 1–100 chars |  |
| `status` | `text` | NOT NULL, CHECK in (`active`, `suspended`, `archived`) |  |
| `time_zone` | `text` | NOT NULL DEFAULT `UTC` | IANA name; see open questions |
| `active_policy_version_id` | `uuid` | FK → `policy_versions`, DEFERRABLE | Null until the first publish |
| `config_version` | `bigint` | NOT NULL DEFAULT 0 | Increases on every publish to Redis |
| `fail_mode_write_tools` | `text` | NOT NULL DEFAULT `closed`, CHECK in (`closed`, `open`) | If S2 is down |
| `fail_mode_read_tools` | `text` | NOT NULL DEFAULT `open`, CHECK in (`closed`, `open`) |  |
| `audit_retention_class` | `text` | NOT NULL DEFAULT `1y`, CHECK in (`30d`, `1y`, `3y`, `7y`) | Replaces audit\_retention\_days (20 Nov 2026). The plan limits the choice: Starter 30d, Team up to 1y, Enterprise any. Copied onto each audit event |
| standard columns + `created_by`, `archived_at` |  |  |  |

**Added for UI alignment:** `daily_budget_micros bigint` (null = no cap), a workspace-wide daily spend cap on top of agent budgets (module M7). It is published in the config bundle, and S1 checks it in the same `budget_reserve` script as the agent budget.

**Added for the LLM proxy:** `restore_llm_replies boolean NOT NULL DEFAULT true`. When true, S1 puts real values back into streamed model replies for this workspace's sessions; when false, replies keep their placeholders. Published to S1 in the config bundle header.

**`memberships`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK | Public id `mem_` + dashed UUID; it is the `{member_id}` in the API (9 Dec 2026, s4-workspaces Q13) |
| `workspace_id` | `uuid` | NOT NULL, FK → `workspaces` |  |
| `user_id` | `uuid` | NOT NULL, FK → `users` |  |
| `role` | `text` | NOT NULL, CHECK in (`owner`, `admin`, `approver`, `viewer`) |  |
| `invited_by` | `uuid` | FK → `users` |  |
| `created_at`, `updated_at`, `version` | standard |  |  |
|  |  | `uq_memberships__workspace_id__user_id` | One role per person per workspace |

Every workspace keeps at least one owner. A check constraint cannot see other rows, so S4 enforces this in the same transaction that changes a role, with a row lock on the workspace.

Who may change what (9 Dec 2026, s4-workspaces Q4): only an owner may give or take the owner role or remove an owner; an admin may change and remove admins, approvers and viewers; any member may leave unless they are the last owner.

**`invites`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK | Public id `inv_` + dashed UUID |
| `workspace_id` | `uuid` | NOT NULL, FK → `workspaces` |  |
| `email` | `citext` | NOT NULL | Only an account with this email can accept |
| `role` | `text` | NOT NULL, CHECK in ( admin , approver , viewer ); owner is only given by changing a member's `role` |  |
| `token_hash` | `bytea` | NOT NULL, unique | The link carries the token; only its hash is stored |
| `expires_at` | `timestamptz` | NOT NULL, CHECK after `created_at` and under `created_at` + 7 days + 1 min | 7 days |
| `accepted_at`, `accepted_by` | `timestamptz`, `uuid` |  |  |
| `created_by`, `created_at` | standard |  |  |
|  |  | unique `(workspace_id, email)` WHERE `accepted_at IS NULL` | One open invite per email |

Cancelling an invite deletes the row. A new invite for an email whose open invite has expired deletes the expired one in the same transaction; an unexpired one is a conflict. Accepting by someone who is already a member marks the invite accepted and changes nothing else (9 Dec 2026, s4-workspaces Q9, Q10).

**`user_action_tokens`** (global, append-only except `used_at`) — added for UI alignment: forgot password (email verification moved to `signup_requests`, 9 Dec 2026)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `user_id` | `uuid` | NOT NULL, FK → `users`, ON DELETE CASCADE |  |
| `purpose` | `text` | NOT NULL, CHECK in (`password_reset`) |  |
| `token_hash` | `bytea` | NOT NULL, unique | SHA-256 of the emailed token; the token is never stored |
| `expires_at` | `timestamptz` | NOT NULL | 30 minutes |
| `used_at` | `timestamptz` |  | Set once; a used token is refused |
| `requested_ip` | `inet` |  |  |
| `created_at` | `timestamptz` | NOT NULL |  |
|  |  | index `(user_id, purpose, created_at)` | Rate limit: 3 per hour per purpose |

A new token of the same purpose marks older unused ones as used. A successful reset also changes `users.security_stamp`, which revokes every refresh token.

**`signup_requests`** (global, append-only except `used_at`) — added 9 Dec 2026: email-first sign-up. The account is created only when the emailed link is used, so no row exists in `users` before its email is proven

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK | UUIDv7 |
| `email` | `citext` | NOT NULL | The address typed at Start sign-up; may belong to an existing account |
| `token_hash` | `bytea` | NOT NULL, unique | SHA-256 of the emailed token. Rows for an existing account also get a random token that is never sent, so every row has the same shape |
| `expires_at` | `timestamptz` | NOT NULL, CHECK after `created_at` and under `created_at` + 61 min | 60 minutes after `created_at`; the minute covers app vs database clock |
| `used_at` | `timestamptz` | CHECK null or after `created_at` − 1 min | Set once by Complete sign-up; a used token is refused |
| `requested_ip` | `inet` |  | Kept 90 days |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | Set by the database; the app may not write it |
|  |  | index `(email, created_at)` | Rate limit: 3 starts per hour per email, counted for new and existing emails alike |

Completing a sign-up creates the user, marks the row used and starts a session in one transaction. A second link for the same email then fails on `uq_users__email`.

**`email_outbox`** (transactional outbox for email) — added for UI alignment: invite, reset and sign-up emails

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | FK → `workspaces` | Null for account emails |
| `to_email` | `citext` | NOT NULL |  |
| `template` | `text` | NOT NULL, CHECK in (`invite`, `password_reset`, `signup_continue`, `signup_existing_account`) | `signup_continue` carries the link to finish creating an account; `signup_existing_account` tells an existing user they already have one (a sign-in link, no token) |
| `payload_enc` | `bytea` | CHECK `(status = 'queued') = (payload_enc IS NOT NULL)` | Envelope-encrypted template data, including the one-time link and `link_expires_at`. Present only while queued (nullable since 9 Dec 2026, s4-workspaces Q19) |
| `status` | `text` | NOT NULL, default `queued`, CHECK in (`queued`, `sent`, `failed`) |  |
| `attempts` | `integer` | NOT NULL DEFAULT 0 | Send attempts so far; 8 at most |
| `next_attempt_at` | `timestamptz` | NOT NULL DEFAULT `now()` | When a queued row is next due; backoff 1 minute doubling to 64 minutes (added 9 Dec 2026, s4-workspaces Q18) |
| `last_error` | `text` | CHECK null or in (`provider_rejected`, `provider_unavailable`, `timeout`, `payload_unreadable`, `link_expired`, `link_off_origin`, `row_invalid`) | A category code, never the provider's text (it can quote the address) |
| `provider_message_id` | `text` |  | From the mail provider |
| `created_at`, `sent_at` | `timestamptz` |  |  |
|  |  | index `(status, next_attempt_at)` | Worker picks due queued rows with `FOR UPDATE SKIP LOCKED`; replaces `(status, created_at)` |
|  |  | index `(workspace_id)` | FK; the invite rate limit counts by workspace |

The row is written in the same transaction as the invite or token, so an email is never lost or sent for a rolled-back change. The sender is a separate worker process with its own login, `s4_system`; the API login `s4_app` can only insert. After sending, or when the row fails for good, the worker clears `payload_enc` so the link does not stay in the database. A payload whose link has expired is marked `failed` (`link_expired`) instead of being sent. Delivery is at least once: the row id is the email's `Message-ID`, so a resend after a crash can be dropped by the receiver.

**`idempotency_keys`** (per user) — added 9 Dec 2026 (s4-workspaces Q26): safe retries for `POST /workspaces` and `POST /workspaces/{ws}/invites`

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `user_id` | `uuid` | NOT NULL, FK → `users` ON DELETE CASCADE |  |
| `scope` | `text` | NOT NULL | Route, with the workspace for invites |
| `key` | `text` | NOT NULL, 1–255 printable ASCII | The client's `Idempotency-Key` header; never logged |
| `request_hash` | `bytea` | NOT NULL, 32 bytes | SHA-256 of the validated body; the same key with another body is a conflict |
| `result` | `jsonb` |  | The use case's output; null until the request finishes. Never a token |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |  |
| `expires_at` | `timestamptz` | NOT NULL, CHECK under `created_at` + 24 h + 1 min | 24 hours |
|  |  | `uq_idempotency_keys__user_id__scope__key` | One result per key |
|  |  | index `(expires_at)` | Clean-up |

The key row is written first, in the same transaction as the change, so a failed request leaves no key and a retry runs again; a concurrent request with the same key waits on the unique index.

## Tables: agents and keys

An agent is one AI application the customer runs; it holds limits, and its keys and grants say what it may reach.

**`agents`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL, FK → `workspaces` |  |
| `name` | `text` | NOT NULL, CHECK `^[a-z0-9-]{2,50}$` | Used in rules: `agent.name == "support-bot"` |
| `description` | `text` | ≤ 500 chars |  |
| `environment` | `text` | NOT NULL, CHECK in (`production`, `staging`, `development`) | Rules can differ by environment |
| `status` | `text` | NOT NULL DEFAULT `active`, CHECK in (`active`, `paused`) | Paused = every call blocked |
| `daily_budget_micros` | `bigint` | ≥ 0 | Null = no daily cap |
| `session_budget_micros` | `bigint` | ≥ 0 | Null = no per-session cap |
| `max_identical_calls` | `integer` | NOT NULL DEFAULT 3, 2–20 | Loop breaker threshold |
| `loop_window_seconds` | `integer` | NOT NULL DEFAULT 120, 10–3600 | Window for the threshold |
| standard columns + `created_by`, `updated_by`, `archived_at` |  |  |  |
|  |  | unique `(workspace_id, name)` WHERE `archived_at IS NULL` | Names reusable after archive |

**Added for UI alignment:** `max_calls_per_minute integer NOT NULL DEFAULT 600`, the agent's gateway rate limit (module M7), published to S1's `rl` keys. `status = paused` is set from the agent page and blocks the agent's calls.

**Added for agents without the LLM proxy:** `max_calls_per_day integer NULL` (NULL = no cap). Money budgets (`daily_budget_micros`, `session_budget_micros`) can only be enforced on model calls that go through `/v1/chat/completions`; an agent that calls its model directly has no cost Vetoflux can see. For those agents this daily call count is the hard limit. S1 counts it in the `calls` field of the agent's `budget:v1` day hash (S1 Redis tab) and refuses past the limit with `VF_CALL_LIMIT_REACHED`.

**`agent_keys`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL |  |
| `agent_id` | `uuid` | NOT NULL, FK `(workspace_id, agent_id)` → `agents` | Composite, so a key cannot point into another workspace |
| `mode` | `text` | NOT NULL, CHECK in (`live`, `test`) | Key starts `vf_live_` or `vf_test_` |
| `key_prefix` | `text` | NOT NULL | First 12 characters, shown in the UI |
| `key_hash` | `bytea` | NOT NULL, unique | HMAC-SHA-256 of the full key |
| `expires_at` | `timestamptz` |  | Null = no expiry |
| `last_used_at` | `timestamptz` |  | Approximate; updated hourly from usage events |
| `revoked_at`, `revoked_by`, `revoke_reason` | `timestamptz`, `uuid`, `text` |  | Revoked keys are kept, never deleted |
| `created_by`, `created_at` | standard |  |  |

The full key is shown once at creation and never again. Rotation: create a second key, switch the app, revoke the first. S4 allows at most two active keys per agent.

**`agent_grants`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL |  |
| `agent_id` | `uuid` | NOT NULL, FK `(workspace_id, agent_id)` → `agents` ON DELETE CASCADE |  |
| `upstream_id` | `uuid` | NOT NULL, FK `(workspace_id, upstream_id)` → `upstreams` |  |
| `tool_scope` | `text` | NOT NULL, CHECK in (`all`, `listed`) |  |
| `allowed_tool_names` | `text[]` | NOT NULL DEFAULT `{}`; must be non-empty when `tool_scope = 'listed'` | Tool names are how MCP calls name tools |
| `created_by`, `created_at`, `updated_at` | standard |  |  |
|  |  | unique `(workspace_id, agent_id, upstream_id)` | One grant per agent per upstream |

A grant only opens access; rules can still block or require approval for a granted tool. No grant means the agent cannot reach that upstream at all.

**Added for the LLM proxy:** two columns that only apply when the upstream's `kind` is `llm_provider`.

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `allowed_models` | `text[]` | NOT NULL DEFAULT `{}`; must be empty unless the upstream is an `llm_provider`; each entry must match an open `model_prices` row for that provider | Empty = every priced model of that provider. A model with no price row is always refused (`VF_MODEL_NOT_GRANTED`), because its cost could not be reserved |
| `max_output_tokens` | `integer` | NULL or 1–200000 | Cap on `max_tokens`. If a request sends none, S1 sets it to this value (default 4096 when NULL) before forwarding, so the worst-case cost is always known and the reservation is never short |

For MCP upstreams `allowed_tool_names` keeps its meaning; for LLM upstreams `tool_scope` must be `all` and `allowed_tool_names` empty.

## Tables: upstreams, credentials and tools

An upstream is one thing an agent reaches through Vetoflux, an MCP server or an LLM provider. Its tools are recorded with a fingerprint of every definition ever seen, which is how a silent change (a rug pull) is caught.

**`upstreams`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL, FK → `workspaces` |  |
| `name` | `text` | NOT NULL, CHECK `^[a-z0-9_-]{2,50}$` | In the gateway URL: `/mcp/{name}` |
| `kind` | `text` | NOT NULL, CHECK in (`mcp_remote`, `mcp_local`, `llm_provider`) | `mcp_local` = reached through the stdio wrapper |
| `provider` | `text` | CHECK in (`openai`, `anthropic`, `gemini`); required when `kind = 'llm_provider'` |  |
| `base_url` | `text` | Must start with `https://`; required unless `kind = 'mcp_local'` |  |
| `transport` | `text` | CHECK in (`streamable_http`, `sse`, `stdio`) | Null for LLM providers |
| `auth_type` | `text` | NOT NULL, CHECK in (`none`, `bearer`, `custom_header`, `basic`) |  |
| `auth_header_name` | `text` | Required when `auth_type = 'custom_header'` |  |
| `status` | `text` | NOT NULL DEFAULT `active`, CHECK in (`active`, `unreachable`, `disabled`) |  |
| `last_synced_at` | `timestamptz` |  | Last successful tool sync |
| `last_error` | `text` | ≤ 1,000 chars | Never contains the credential |
| standard columns + `created_by`, `updated_by`, `archived_at` |  |  |  |
|  |  | unique `(workspace_id, name)` WHERE `archived_at IS NULL` |  |

**`upstream_credentials`** (versioned)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL |  |
| `upstream_id` | `uuid` | NOT NULL, FK `(workspace_id, upstream_id)` → `upstreams` |  |
| `credential_version` | `integer` | NOT NULL, ≥ 1 | 1, 2, 3 … per upstream |
| `ciphertext` | `bytea` | NOT NULL | AES-256-GCM output with its 16-byte tag appended |
| `nonce` | `bytea` | NOT NULL, exactly 12 bytes | Never reused with the same data key |
| `wrapped_dek` | `bytea` | NOT NULL | Data key encrypted by the master key |
| `kek_id` | `text` | NOT NULL | Which master key version wrapped it |
| `is_current` | `boolean` | NOT NULL |  |
| `created_by`, `created_at` | standard |  |  |
|  |  | unique `(upstream_id, credential_version)`; unique `(upstream_id)` WHERE `is_current` | Exactly one current credential |

Old versions are kept for 7 days after rotation, so in-flight calls do not fail, then hard-deleted. Added in the sync review (19 Nov 2026): credential\_hint text NOT NULL, the last 4 characters of the secret (or empty for auth\_type none), so admins can tell which token is in use without the secret ever leaving the vault.

**`tools`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL |  |
| `upstream_id` | `uuid` | NOT NULL, FK `(workspace_id, upstream_id)` → `upstreams` |  |
| `name` | `text` | NOT NULL, 1–128 chars | As the MCP server names it |
| `title` | `text` |  | Human-readable title if the server gives one |
| `current_fingerprint_id` | `uuid` | FK → `tool_fingerprints`, DEFERRABLE | The definition the server serves now |
| `approved_fingerprint_id` | `uuid` | FK → `tool_fingerprints`, DEFERRABLE | The last definition a person approved |
| `status` | `text` | NOT NULL, CHECK in (`active`, `held`, `disabled`) | `held` when current ≠ approved, so a new tool is held until its first review and a changed one until its new definition is reviewed; disabled only when an admin turns the tool off for every agent (PATCH tool), and calls then get VF\_TOOL\_DISABLED |
| `reads_private` | `boolean` | NOT NULL DEFAULT false | Labels used by injection defense |
| `reads_untrusted` | `boolean` | NOT NULL DEFAULT false |  |
| `sends_external` | `boolean` | NOT NULL DEFAULT false |  |
| `writes_data` | `boolean` | NOT NULL DEFAULT false |  |
| `label_source` | `text` | NOT NULL, CHECK in (`suggested`, `confirmed`) | Suggested by S2, confirmed by a person |
| `first_seen_at`, `last_seen_at` | `timestamptz` | NOT NULL |  |
| standard columns + `archived_at` |  |  | Archived when the server stops listing it |
|  |  | unique `(workspace_id, upstream_id, name)` |  |

**Added in Step 8 (G1):** `tools.can_receive_pii boolean NOT NULL DEFAULT false`. S1 restores real PII values into a call only when the target tool has this set; for any other tool, placeholders pass through unchanged. It is set by a person and is part of the config bundle.

**`tool_fingerprints`** (append-only, except review fields)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL |  |
| `tool_id` | `uuid` | NOT NULL, FK `(workspace_id, tool_id)` → `tools` |  |
| `description_hash` | `bytea` | NOT NULL, 32 bytes | SHA-256 of the canonical description |
| `schema_hash` | `bytea` | NOT NULL, 32 bytes | SHA-256 of the canonical input schema |
| `definition` | `jsonb` | NOT NULL, ≤ 64 KB | The full definition exactly as received |
| `scan_findings` | `jsonb` |  | S2's injection scan of the description |
| `status` | `text` | NOT NULL, CHECK in (`pending_review`, `approved`, `rejected`) |  |
| `reviewed_by`, `reviewed_at` | `uuid`, `timestamptz` |  |  |
| `created_at` | standard |  | First time this exact definition was seen |
|  |  | unique `(tool_id, description_hash, schema_hash)` | Each distinct definition stored once |

`tools` and `tool_fingerprints` point at each other, so both foreign keys are DEFERRABLE INITIALLY DEFERRED: a new tool and its first fingerprint are inserted in one transaction and checked at commit.

## Tables: policies, versions and rules

A workspace's rules live in numbered versions: one editable draft at a time, published versions frozen forever, and the workspace pointing at the active one. Rollback is just pointing back at an older version.

**`policy_versions`** (versioned)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL, FK → `workspaces` |  |
| `version_no` | `integer` | NOT NULL, ≥ 1 | 1, 2, 3 … per workspace; shown as "v12" |
| `status` | `text` | NOT NULL, CHECK in (`draft`, `published`, `superseded`, `discarded`) |  |
| `based_on_version_id` | `uuid` | FK → `policy_versions` | The version this draft started from |
| `change_note` | `text` | ≤ 1,000 chars | Required to publish |
| `compiled_bundle` | `bytea` |  | S2's validated, compiled form (Protobuf); set when validation passes |
| `bundle_hash` | `bytea` | 32 bytes | SHA-256 of the bundle; recorded on audit events |
| `validated_at` | `timestamptz` |  |  |
| `published_by`, `published_at` | `uuid`, `timestamptz` |  |  |
| `created_by`, `created_at`, `updated_at`, `version` | standard |  | `version` guards concurrent draft edits |
|  |  | unique `(workspace_id, version_no)`; unique `(workspace_id)` WHERE `status = 'draft'` | One draft at a time |

Once published, a version is frozen: a trigger rejects any UPDATE except moving `status` from `published` to `superseded`. Rows in `policy_rules` belonging to a non-draft version are frozen the same way.

**`policy_rules`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL |  |
| `policy_version_id` | `uuid` | NOT NULL, FK `(workspace_id, policy_version_id)` → `policy_versions` ON DELETE CASCADE | Cascade only matters for discarded drafts |
| `rule_key` | `text` | NOT NULL, CHECK `^[a-z0-9-]{2,60}$` | Stable across versions: `refund-over-1000` |
| `name` | `text` | NOT NULL, 1–100 chars |  |
| `description` | `text` | ≤ 1,000 chars |  |
| `priority` | `integer` | NOT NULL DEFAULT 100 | Lower runs first; matters only for display and tie-breaks |
| `expression` | `text` | NOT NULL, ≤ 4 KB | CEL over the fields listed in the API doc (Policies), with S2's helper functions: `sql.statement(args.query) == "delete" && !sql.has_where(args.query)` |
| `action` | `text` | NOT NULL, CHECK in (`allow`, `block`, `require_approval`, `log_only`) |  |
| `approval_route` | `text` | Required when `action = 'require_approval'` | Which approver group S3 notifies: `finance` |
| `agent_message` | `text` | ≤ 500 chars | What a blocked agent is told |
| `template_id` | `uuid` | FK → `rule_templates` | If created from a template |
| `is_enabled` | `boolean` | NOT NULL DEFAULT true |  |
| `created_at` | standard |  |  |
|  |  | unique `(policy_version_id, rule_key)` |  |

**How rules combine:** every enabled rule whose expression matches is collected, and the strictest action wins: `block` over `require_approval` over `allow`. `log_only` rules are recorded but never change the outcome, which is how a new rule is tried safely before it is enforced. If no rule matches, the call is allowed.

**`rule_templates`** (global, seeded)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `template_key` | `text` | NOT NULL, unique | `sql-block-drop`, `refund-limit`, `pii-mask-india` |
| `category` | `text` | NOT NULL, CHECK in (`sql`, `payments`, `pii`, `injection`, `budget`, `general`) |  |
| `name`, `description` | `text` | NOT NULL |  |
| `expression_template` | `text` | NOT NULL | CEL with named parameters: `args.amount > {{limit}}` |
| `parameters` | `jsonb` | NOT NULL | Each parameter's name, type, default |
| `default_action` | `text` | NOT NULL, same CHECK as `policy_rules.action` |  |
| `template_version` | `integer` | NOT NULL | Seeds update templates by adding a version, not editing |
| `is_active` | `boolean` | NOT NULL DEFAULT true |  |
| `created_at` | standard |  |  |

**`model_prices`** (global; added in Step 8, G2)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `price_version` | `text` | NOT NULL, unique | `openai/gpt-4.1-mini/2026-06`; recorded on usage events |
| `provider`, `model` | `text` | NOT NULL |  |
| `input_micros_per_mtok` | `bigint` | NOT NULL, ≥ 0 | Price per million input tokens, in micros |
| `cached_input_micros_per_mtok` | `bigint` | ≥ 0 | Null if the provider has no cached rate |
| `output_micros_per_mtok` | `bigint` | NOT NULL, ≥ 0 |  |
| `currency` | `char(3)` | NOT NULL DEFAULT `USD` |  |
| `valid_from`, `valid_to` | `timestamptz` | `valid_from` NOT NULL | Null `valid_to` = current price |
| `created_by`, `created_at` | standard |  |  |
|  |  | unique `(provider, model)` WHERE `valid_to IS NULL` | One current price per model |

Prices change by adding a new row and closing the old one, never by editing, so old costs can always be recomputed. Current prices are copied into every config bundle for S1's budget reservations.

## Tables: config publishing, outbox and notifications

These three tables move S4's data out to other services reliably: to Redis for the gateway, to Kafka for everyone else, and back in as notifications.

**`config_publications`** (append-only)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL, FK → `workspaces` |  |
| `config_version` | `bigint` | NOT NULL | Copied from `workspaces.config_version` after the increment |
| `policy_version_id` | `uuid` | FK → `policy_versions` | Active policy at that moment |
| `reason` | `text` | NOT NULL, CHECK in (`key_created`, `key_revoked`, `agent_changed`, `upstream_changed`, `tool_approved`, `policy_published`, `manual`) |  |
| `bundle_hash` | `bytea` | NOT NULL, 32 bytes | SHA-256 of what was written to Redis |
| `redis_status` | `text` | NOT NULL, CHECK in (`pending`, `written`, `failed`) |  |
| `error` | `text` |  |  |
| `published_by`, `published_at` | `uuid`, `timestamptz` |  | Null user = system |
|  |  | unique `(workspace_id, config_version)` |  |

Flow: one transaction increments `workspaces.config_version` and inserts a `pending` row and an outbox event. A publisher then writes the `cfg:*` keys carrying that version number and marks the row `written`. A gateway always keeps the highest version it has seen, so a late or repeated write can never roll config backwards.

**`outbox_events`** (transactional outbox)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK | Also the Kafka event's `event_id`, so consumers can drop duplicates |
| `workspace_id` | `uuid` | NOT NULL | Kafka message key |
| `topic` | `text` | NOT NULL | `vf.config-changes.v1`, `vf.tool-changes.v1` |
| `event_type` | `text` | NOT NULL | `agent.key_revoked`, `policy.published`; workspaces and members: `workspace.created`, `membership.added`, `membership.role_changed`, `membership.removed`, `membership.invited`, `membership.invite_cancelled` (9 Dec 2026, s4-workspaces Q15). Payloads carry ids, never emails or names |
| `schema_version` | `integer` | NOT NULL |  |
| `payload` | `bytea` | NOT NULL | Protobuf-encoded event |
| `created_at` | standard |  |  |
| `published_at` | `timestamptz` |  | Null until sent to Kafka |
| `attempts` | `integer` | NOT NULL DEFAULT 0 |  |
| `last_error` | `text` |  |  |

**Why an outbox:** saving a change and sending its Kafka event are two separate systems. If S4 crashed between them, the database and Kafka would disagree. With the outbox, the change and its event are saved in the same database transaction. A relay then reads unsent rows in order (`FOR UPDATE SKIP LOCKED`), sends them, and stamps `published_at`. An event can be sent twice after a crash, never lost, and consumers drop duplicates by `id`. Sent rows are deleted after 7 days.

**`notifications`**

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK |  |
| `workspace_id` | `uuid` | NOT NULL |  |
| `user_id` | `uuid` | FK → `users` | Null = every admin and owner in the workspace |
| `kind` | `text` | NOT NULL, CHECK in (`alert`, `tool_changed`, `approval_pending`, `key_expiring`, `system`) |  |
| `severity` | `text` | NOT NULL, CHECK in (`info`, `warning`, `critical`) |  |
| `title` | `text` | NOT NULL, ≤ 200 chars |  |
| `body` | `text` | ≤ 2,000 chars | Placeholders only, never raw PII |
| `link_path` | `text` |  | Dashboard path to open |
| `source_event_id` | `uuid` | unique | The `vf.alerts.v1` event it came from; makes consuming idempotent |
| `read_at` | `timestamptz` |  |  |
| `created_at` | standard |  | Deleted after 90 days |

## ER diagram

`workspaces` is the hub: every tenant-owned table hangs off it, and `users` is the only entity that spans workspaces, through `memberships`.

```mermaid
erDiagram
    users ||--o{ user_external_logins : "signs in with"
    users ||--o{ refresh_tokens : "holds"
    users ||--o{ memberships : "has"
    workspaces ||--o{ memberships : "has"
    workspaces ||--o{ invites : "sends"
    workspaces ||--o{ agents : "owns"
    agents ||--o{ agent_keys : "authenticates with"
    agents ||--o{ agent_grants : "is granted"
    workspaces ||--o{ upstreams : "connects"
    upstreams ||--o{ agent_grants : "is reachable via"
    upstreams ||--o{ upstream_credentials : "uses"
    upstreams ||--o{ tools : "exposes"
    tools ||--o{ tool_fingerprints : "has versions"
    tool_fingerprints |o--o| tools : "current / approved"
    workspaces ||--o{ policy_versions : "versions"
    workspaces |o--o| policy_versions : "active version"
    policy_versions ||--o{ policy_rules : "contains"
    rule_templates |o--o{ policy_rules : "seeds"
    workspaces ||--o{ config_publications : "publishes"
    policy_versions |o--o{ config_publications : "included in"
    workspaces ||--o{ outbox_events : "emits"
    workspaces ||--o{ notifications : "receives"
    users |o--o{ notifications : "addressed to"

    users {
        uuid id PK
        citext email UK
        text display_name
        boolean has_mfa
    }
    workspaces {
        uuid id PK
        text slug UK
        text status
        uuid active_policy_version_id FK
        bigint config_version
    }
    memberships {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        text role
    }
    invites {
        uuid id PK
        uuid workspace_id FK
        citext email
        bytea token_hash UK
    }
    user_external_logins {
        uuid id PK
        uuid user_id FK
        text provider
        text provider_user_id
    }
    refresh_tokens {
        uuid id PK
        uuid user_id FK
        bytea token_hash UK
        uuid family_id
    }
    agents {
        uuid id PK
        uuid workspace_id FK
        text name
        text status
        bigint daily_budget_micros
    }
    agent_keys {
        uuid id PK
        uuid agent_id FK
        bytea key_hash UK
        text key_prefix
        timestamptz revoked_at
    }
    agent_grants {
        uuid id PK
        uuid agent_id FK
        uuid upstream_id FK
        text tool_scope
        text allowed_models "text[], LLM only"
        integer max_output_tokens
    }
    upstreams {
        uuid id PK
        uuid workspace_id FK
        text name
        text kind
        text base_url
    }
    upstream_credentials {
        uuid id PK
        uuid upstream_id FK
        integer credential_version
        bytea ciphertext
        boolean is_current
    }
    tools {
        uuid id PK
        uuid upstream_id FK
        text name
        uuid current_fingerprint_id FK
        uuid approved_fingerprint_id FK
        text status
    }
    tool_fingerprints {
        uuid id PK
        uuid tool_id FK
        bytea description_hash
        bytea schema_hash
        text status
    }
    policy_versions {
        uuid id PK
        uuid workspace_id FK
        integer version_no
        text status
        bytea bundle_hash
    }
    policy_rules {
        uuid id PK
        uuid policy_version_id FK
        text rule_key
        text expression
        text action
    }
    rule_templates {
        uuid id PK
        text template_key UK
        text category
    }
    config_publications {
        uuid id PK
        uuid workspace_id FK
        bigint config_version
        text redis_status
    }
    outbox_events {
        uuid id PK
        uuid workspace_id FK
        text topic
        timestamptz published_at
    }
    notifications {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        text kind
        timestamptz read_at
    }
```

The diagram shows only key fields; the table specs above are the full definition.

`user_action_tokens` and `email_outbox` hang off `users` and `workspaces`; they are drawn in the dbdiagram.io file (`1_vf_control_S4.dbml`), not in this sketch.

## Indexes, row-level security and retention

Every index below serves a named access pattern from the top of this tab; nothing is indexed "just in case".

**Indexes** (beyond primary keys)

| Table | Index | Serves |
| --- | --- | --- |
| `users` | unique `email` | A1 |
| `user_external_logins` | unique `(provider, provider_user_id)`; unique `(user_id, provider)` | A1 |
| `refresh_tokens` | unique `token_hash`; `(family_id)`; `(expires_at)` | Sign-in, reuse detection, purge |
| `signup_requests` | unique `token_hash`; `(email, created_at)` | Complete sign-up; the per-email rate limit |
| `workspaces` | unique `slug` | URL lookup |
| `memberships` | unique `(workspace_id, user_id)`; `(user_id)`; `(invited_by)` | A2; A1 "my workspaces"; FK |
| `invites` | unique `token_hash`; unique `(workspace_id, email)` WHERE open; `(created_by)`; `(accepted_by)` | A14; FKs |
| `email_outbox` | `(status, next_attempt_at)`; `(workspace_id)` | Email worker; invite rate limit |
| `idempotency_keys` | unique `(user_id, scope, key)`; `(expires_at)` | Retried POSTs; clean-up |
| `agents` | unique `(workspace_id, name)` WHERE not archived | A3 |
| `agent_keys` | unique `key_hash`; `(workspace_id, agent_id)` WHERE `revoked_at IS NULL` | A4, A11 |
| `agent_grants` | unique `(workspace_id, agent_id, upstream_id)`; `(workspace_id, upstream_id)` | A11 |
| `upstreams` | unique `(workspace_id, name)` WHERE not archived | A3, A5 |
| `upstream_credentials` | unique `(upstream_id, credential_version)`; unique `(upstream_id)` WHERE `is_current` | A5, A11 |
| `tools` | unique `(workspace_id, upstream_id, name)`; `(workspace_id, status)` WHERE `status = 'held'` | A6; review queue |
| `tool_fingerprints` | unique `(tool_id, description_hash, schema_hash)`; `(workspace_id, status)` WHERE `pending_review` | A6, A7 |
| `policy_versions` | unique `(workspace_id, version_no)`; unique `(workspace_id)` WHERE draft | A8, A9 |
| `policy_rules` | unique `(policy_version_id, rule_key)` | A8, A10 |
| `config_publications` | unique `(workspace_id, config_version)`; `(redis_status)` WHERE `pending` | A11 |
| `outbox_events` | `(created_at)` WHERE `published_at IS NULL` | A12 |
| `notifications` | `(workspace_id, user_id, created_at DESC)` WHERE `read_at IS NULL`; unique `source_event_id` | A13 |

**Search indexes (added for workspace search):** `pg_trgm` GIN indexes on `agents.name`, `upstreams.name`, `tools.name` and `policy_rules.rule_key`, each with `workspace_id` filtered first by RLS. They back `GET /workspaces/{ws}/search` for the Ctrl K box.

**Two rules that are easy to miss**

- **Composite foreign keys need a matching unique key on the parent.** Every parent referenced as `(workspace_id, id)` (`agents`, `upstreams`, `tools`, `policy_versions`) also gets `UNIQUE (workspace_id, id)`.
- **Postgres does not index foreign-key columns automatically.** Every foreign-key column not already covered above gets its own index, or deletes and joins on the parent turn into full scans.

**Row-level security**

| Policy | Applies to | Condition |
| --- | --- | --- |
| `tenant_isolation` | Every tenant-owned table | `workspace_id = current_setting('app.workspace_id')::uuid` (on `workspaces` itself: `id = …`; on `memberships` not for INSERT, see below) |
| `own_memberships` | `memberships` (read only) | `user_id = current_setting('app.user_id')::uuid`, so sign-in can list a person's workspaces before one is chosen |
| `member_workspaces` | `workspaces` (SELECT) | `id` is a workspace the `app.user_id` user is a member of: list my workspaces, `GET /me`, and the authorizer's check that the workspace is `active` (a suspended or archived workspace denies every `{ws}` route) |
| `workspace_creation` | `workspaces` (INSERT) | `id = app.workspace_id AND created_by = app.user_id`: creation runs before any membership exists |
| `owner_at_creation` | `memberships` (INSERT) | `role = 'owner'`, `user_id = app.user_id`, the workspace is `app.workspace_id`, was created by that user and has no membership yet. `tenant_isolation` on `memberships` covers SELECT, UPDATE and DELETE only, so no other path can insert a membership |
| `invite_acceptance` | `memberships` (INSERT) | `user_id = app.user_id`, and an unaccepted, unexpired invite with `token_hash = app.invite_token_hash` has the same `workspace_id`, the same `role` and the caller's email. The database itself refuses a membership no invite backs |
| `own_invite` | `invites` (SELECT, UPDATE) | `token_hash = app.invite_token_hash`; UPDATE only sets `accepted_at` and `accepted_by = app.user_id`. Used to accept, like `own_signup_request_use` |
| `invite_email_insert` | `email_outbox` (INSERT) | `workspace_id = app.workspace_id AND template = 'invite'` |
| `email_delivery` | `email_outbox` (SELECT, UPDATE) | Login `s4_system` only, all rows; UPDATE of the delivery columns only. `s4_app` never reads this table, so it cannot read a link back |
| `invite_acceptance_event` | `outbox_events` (INSERT) | `event_type = 'membership.added'` and `workspace_id` of the invite with `token_hash = app.invite_token_hash` accepted by `app.user_id` in the same transaction. Other `s4_app` inserts use `tenant_isolation` |
| `own_idempotency_keys` | `idempotency_keys` | `user_id = app.user_id` |
| `own_identity` | `users`, `user_external_logins`, `refresh_tokens` | `user_id` (or `id`) `= current_setting('app.user_id')::uuid`; the sign-in lookup by email runs through a single SECURITY DEFINER function |
| `own_signup_request` | `signup_requests` (SELECT) | `token_hash` equals the transaction setting `app.signup_token_hash`, so the app sees only the request whose token it holds, never other people's pending emails |
| `own_signup_request_use` | `signup_requests` (UPDATE of `used_at` only) | Same token match, and only unused → used, so a used link cannot be reopened |
| `signup_request_insert` | `signup_requests` (INSERT) | Any row, but only `id`, `email`, `token_hash`, `expires_at`, `requested_ip` (column grant): Start sign-up runs before anyone is known. The per-email count runs through a SECURITY DEFINER function that also takes an advisory lock on the email, so concurrent starts cannot pass the limit together |
| `signup_email_insert` | `email_outbox` (INSERT) | `workspace_id IS NULL` and `template` in (`signup_continue`, `signup_existing_account`); no user exists yet to tie `to_email` to |
| `system_jobs` | `outbox_events`, `config_publications` | Login `s4_system` only, all rows; used by the relay and the config publisher, which work across workspaces |
| `retention_read`, `retention_delete` | `signup_requests`, `invites`, `idempotency_keys` (SELECT of ids and timestamps only, DELETE); `email_outbox` (DELETE) | Login `s4_system` only, and only rows already past the retention table's age rule below; added 10 Dec 2026, s4-workspaces Q22. A bug in the clean-up job cannot delete a live row; a queued email is never deleted |
| none | `rule_templates` | Global and read-only to `s4_app` |

**SECURITY DEFINER functions for workspaces** (added 9 Dec 2026, s4-workspaces Q11, Q12). Same rules as the identity functions: `search_path = pg_catalog, public, pg_temp`, schema-qualified names, owned by `s4_migrator`, `EXECUTE` revoked from `PUBLIC` and granted to `s4_app` only.

| Function | Returns | Why |
| --- | --- | --- |
| `workspaces_member_profiles(p_workspace_id)` | Membership id, user id, role, version, joined at, email, display name; rows only when `p_workspace_id = app.workspace_id` and `app.user_id` is a member of it | `users` is `own_identity`, so a member list cannot read other members' names any other way |
| `workspaces_invite_emails_since(p_workspace_id, p_since)` | The number of `invite` rows in `email_outbox` for that workspace since `p_since`; raises an error outside that workspace's context | The invite limit (20 per workspace per hour) counts emails, so cancelled invites still count, and `s4_app` still cannot read the outbox |
| `workspaces_count_created_by(p_user_id)` | The number of workspaces `p_user_id` created, including ones they have left; raises unless `p_user_id` is the user in context; holds a per-user advisory lock until the transaction ends | The cap of 10 workspaces per user; row-level security would hide a workspace the creator left, and the lock stops parallel creates from all passing |

**Retention and clean-up jobs** (run nightly)

| Data | Rule |
| --- | --- |
| `refresh_tokens` | Delete 30 days after expiry or revoke |
| `signup_requests` | Delete 90 days after `created_at` (they hold emails and IPs of people who may never become users) |
| `invites` | Delete 30 days after expiry or acceptance |
| `upstream_credentials` | Delete non-current versions 7 days after rotation |
| `outbox_events` | Delete 7 days after `published_at` |
| `email_outbox` | Delete 30 days after `sent` or `failed` (the payload is already cleared) |
| `idempotency_keys` | Delete after `expires_at` (24 hours) |
| `notifications` | Delete after 90 days |
| IP addresses | Set to null after 90 days |
| Archived workspace | Purge its configuration 30 days after archiving |

## Open questions

- [ ] `approval_route` is free text in rules, while approver groups live in S3. Decided 19 Nov 2026: Validate checks every route against S3 and returns a warning (not an error) for a route with no group, because the default group decides those; Publish shows the warning again.
- [ ] Should `agent_keys.last_used_at` be kept in S4 at all, or shown from S6's usage data instead (one fewer Kafka consumer in S4)?
- [ ] Is one policy per workspace enough, or do customers need separate policies per environment (production vs staging) in v1?
- [ ] Tool labels are per tool for the whole workspace. Is there a case where one agent should treat a tool as untrusted and another should not?
