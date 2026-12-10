# Vetoflux — API Documentation

Nov 18, 2026 · @Muhammad Nasif

## Overview

Vetoflux exposes 109 HTTP endpoints (104 public, 4 internal) and 7 gRPC methods, plus 6 Kafka topics. Only two APIs face the outside world: the Gateway (S1) for AI agents and the Control Plane (S4) for people; Slack reaches the Approval Service (S3) through two signed webhooks. Everything else is internal.

&#91;embedded content: Vetoflux service interactions · 6 services, 3 outside callers\]

The gateway is the only service on the agent's path, and it reads its config from Redis, so S4 being down never stops agent traffic. Audit and insights get their data from Kafka events, never from synchronous calls.

| From | To | Protocol | What for | Section |
| --- | --- | --- | --- | --- |
| AI agent | S1 Gateway | HTTPS (MCP JSON-RPC, OpenAI API) | Tool and LLM calls, approval tickets | S1 Edge Gateway API |
| Person or script | S4 Control Plane | HTTPS REST `/api/v1` | Set-up, policies, approvals, audit, insights | S4 parts 1–4 |
| Slack | S3 Approvals | HTTPS webhooks | Button clicks, app install | Internal HTTP APIs |
| S1 | S2 Policy Engine | gRPC | `Evaluate`, `Scan` on every call | gRPC contracts |
| S1 | S3 Approvals | gRPC | `CreateApproval`, `GetApproval`, `ConsumeApproval` | gRPC contracts |
| S4 | S2 Policy Engine | gRPC | `ValidatePolicy`, `ScanToolDefinition`, `Evaluate` for draft tests | gRPC contracts |
| S6 | S2 Policy Engine | gRPC | `Evaluate` in replay mode | gRPC contracts |
| S2, S6 | S4 internal | HTTPS (mTLS) | Compiled policy bundles | Internal HTTP APIs |
| S1 | S6 internal | HTTPS (mTLS) | Rebuild budgets after a Redis loss | Internal HTTP APIs |
| S4 | S3, S5, S6 internal | HTTPS (mTLS) | Approvals, audit and insights reads for the dashboard | S4 parts 3–4 |
| S4, S3 (S1 reads) | Redis | Redis | Config bundle; approval wake-up signal | Conventions |
| S1, S3, S4, S6 | S3, S4, S5, S6 | Kafka | Decisions, usage, approvals, tool and config changes, alerts | Async events |

## Conventions

Every HTTP API in Vetoflux follows the same rules, so a client written for one part works for the rest.

### Base URLs and environments

| API | Variable | Production example | Who calls it |
| --- | --- | --- | --- |
| Gateway (S1) | `gateway_url` | `https://gateway.vetoflux.dev` | Customer agents and SDKs |
| Control Plane (S4) | `api_url` + `/api/v1` | `https://api.vetoflux.dev/api/v1` | Dashboard, customer automation |
| Approval Service Slack endpoints (S3) | `approvals_url` | `https://approvals.vetoflux.dev` | Slack only |
| Control Plane internal | `control_internal_url` | `https://control.internal.vetoflux:8443` | S2, S6 |
| Insights internal (S6) | `insights_internal_url` | `https://insights.internal.vetoflux:8443` | S1 recovery job |

Postman has three environments with these variables filled in: Local, Staging and Production.

### Authentication

| Caller | How it proves who it is | Lifetime |
| --- | --- | --- |
| AI agent → Gateway | `Authorization: Bearer vf_live_…` or `vf_test_…` agent key; stored only as an HMAC hash | Until revoked; at most 2 active keys per agent |
| Person → Control Plane | `Authorization: Bearer <access_token>` from Sign in; refresh token in an HTTP-only cookie, rotated on every use | Access token 15 minutes |
| Service → service | mTLS certificate per service + `x-vf-service-token` (signed; carries calling service, `workspace_id`, `request_id`) | Minutes |
| Slack → Approval Service | Slack request signature and timestamp, plus a one-time nonce | Per request |

### Roles

Every Control Plane endpoint checks the caller's workspace role. The dashboard uses the same rules to disable buttons.

| Action | Owner | Admin | Approver | Viewer |
| --- | --- | --- | --- | --- |
| Read any page or list | Yes | Yes | Yes | Yes |
| Decide approvals (must also be in the approval's group) | Yes | Yes | Yes | No |
| Agents, keys, grants, upstreams, tool labels and reviews | Yes | Yes | No | No |
| Edit, validate, test, replay, publish and roll back policies | Yes | Yes | No | No |
| Workspace settings, approver groups, Slack, alert rules | Yes | Yes | No | No |
| Invite members, list invites, change roles, remove members | Yes | Yes | No | No |
| Start integrity checks and audit exports | Yes | Yes | No | Yes |
| Archive the workspace | Yes | No | No | No |

The last owner can never be removed or demoted (`VF_LAST_OWNER`). Only an owner may give or take the owner role or remove an owner; an admin may change and remove admins, approvers and viewers; any member may leave unless they are the last owner (decided 9 Dec 2026). A suspended or archived workspace refuses every `{ws}` route.

### Request rules

- **IDs** carry a readable prefix in the public API: `ws_`, `usr_`, `mem_` (a membership), `inv_` (an invite), `agt_`, `key_`, `up_`, `tool_`, `fp_`, `pol_`, `apr_`, `grp_`, `alr_`, `rpl_`, `exp_`, `ver_`. Inside the databases they are UUIDv7.
- **Money** is in micros of USD: $1.00 = `1000000`. No floats anywhere.
- **Time** is ISO 8601 in UTC; ranges use `from` and `to`.
- **Lists** use cursor pagination: `?limit=50&cursor=…`, response has `next_cursor` (null on the last page).
- **Updates** send back the `version` they read. A stale version returns `409 VF_VERSION_CONFLICT`, so two admins never overwrite each other silently.
- **Retries** on POST are safe with an `Idempotency-Key` header: repeating it returns the first result. The key is 1–255 printable ASCII characters, belongs to one user and one route, and is kept 24 hours. The same key with a different body returns `409 VF_CONFLICT`; a request that failed stores nothing, so its retry runs again. Supported so far on Create workspace and Invite a teammate.
- **Session**: agents send `x-vetoflux-session: <conversation id>` on every call, so the gateway can track taint, loops and PII placeholders across a conversation.
- **PII** never leaves Vetoflux raw in any response: arguments and results show placeholders such as `[EMAIL_1]`.
- **Versioning** is in the path (`/api/v1`, `/v1/...`) and in package names for gRPC (`vetoflux.policy.v1`) and Kafka topics (`vf.decisions.v1`). Breaking changes get a new version; old ones run side by side until retired.

### Error format

All HTTP errors share one shape:

```json
{ "code": "VF_NOT_FOUND", "message": "Agent agt_0193a0c902d1 not found", "rule_id": null, "request_id": "0193f1c0-…", "retryable": false }
```

`code` is stable and meant for programs; `message` is for people; `retryable` tells the client whether trying again can help.

| HTTP | Code | When |
| --- | --- | --- |
| 400 | `VF_VALIDATION_FAILED` | Body or query fails validation (`details` lists fields) |
| 401 | `VF_UNAUTHENTICATED`, `VF_KEY_INVALID`, `VF_TOKEN_EXPIRED` | Missing, expired or revoked credential |
| 403 | `VF_FORBIDDEN`, `VF_UPSTREAM_NOT_GRANTED` | Role or grant does not allow it |
| 404 | `VF_NOT_FOUND` | Not in this workspace (also used to hide other tenants' objects) |
| 409 | `VF_VERSION_CONFLICT`, `VF_CONFLICT`, `VF_IN_USE` | State changed or blocks the action |
| 422 | Domain codes such as `VF_RULE_INVALID`, `VF_DRAFT_NOT_VALIDATED` | Request is valid but the business rule says no |
| 429 | `VF_RATE_LIMITED`, `VF_BUDGET_EXCEEDED` | Too fast, or out of budget; see `Retry-After` |
| 503 | `VF_GATEWAY_UNAVAILABLE`, `VF_DEPENDENCY_UNAVAILABLE` | Cannot check safely right now; retryable |

MCP calls are JSON-RPC, so the gateway reports decisions as a JSON-RPC `error` with the same fields inside `error.data`. gRPC uses standard status codes with a `google.rpc.ErrorInfo` detail (`reason: "VF_…"`, `domain: "vetoflux.dev"`).

### Examples

Every endpoint and every gRPC method has exactly two examples: one **Success** and one **Error** (the most likely failure for that endpoint). The tables below name both.

## S1 Edge Gateway API (public)

The gateway is the only API a customer's AI agent talks to: 11 endpoints, all on `gateway_url`, all authenticated with an agent key. The agent points its MCP client or OpenAI SDK at Vetoflux instead of the real server; nothing else in the agent changes.

### What happens on every call

1. Check the agent key (Redis `keyidx`), the grant for this upstream and tool, and the rate limit.
2. Check loops and the session's taint flags, then reserve budget (one Lua script, `precheck_tool_call`).
3. Ask the Policy Engine (gRPC `Evaluate`, 50 ms deadline) for a verdict.
4. Allow → forward to the upstream with the real credential. Block → return a JSON-RPC error. Require approval → create an approval in S3 and hold the call up to 2 minutes.
5. Scan the result (gRPC `Scan`), swap PII for placeholders, settle the real cost, write the decision event to Kafka.

### Endpoints

| Area | Endpoint | Method and path | Success | Error |
| --- | --- | --- | --- | --- |
| MCP proxy | Initialize MCP session | `POST /mcp/{upstream}` | 200 session started, returns `Mcp-Session-Id` | 401 `VF_KEY_INVALID` |
| MCP proxy | List tools | `POST /mcp/{upstream}` (`tools/list`) | 200 only granted tools that are not held or disabled | 403 `VF_UPSTREAM_NOT_GRANTED` |
| MCP proxy | Call a tool | `POST /mcp/{upstream}` (`tools/call`) | 200 result with `[EMAIL_1]` placeholders | 200 JSON-RPC -32001 blocked by a rule |
| MCP proxy | Call a tool that needs approval | `POST /mcp/{upstream}` (`tools/call`) | 200 approved in time and executed | 200 JSON-RPC -32002 approval still pending |
| LLM proxy | Create chat completion | `POST /v1/chat/completions` | 200 completion, PII restored in the reply | 429 `VF_BUDGET_EXCEEDED` |
| LLM proxy | List models | `GET /v1/models` | 200 models from granted providers | 403 `VF_UPSTREAM_NOT_GRANTED` |
| Stdio wrapper | Check an outgoing tool call | `POST /v1/wrap/check` | 200 `verdict: allow` + message to pass on | 403 `VF_POLICY_BLOCKED` |
| Stdio wrapper | Inspect a tool result | `POST /v1/wrap/result` | 200 masked result | 413 `VF_PAYLOAD_TOO_LARGE` (over 4 MB) |
| Approval tickets | Get approval status | `GET /v1/approvals/{approval_id}` | 200 `approved`; retry with `x-vetoflux-approval-id` within 15 minutes of the approval (the approval itself stays open until its group's expiry, 24 hours by default) | 404 `VF_NOT_FOUND` |
| Health | Liveness | `GET /healthz` | 200 `ok` | 503 `draining` |
| Health | Readiness | `GET /readyz` | 200 `ready` with per-dependency checks | 503 Redis unreachable |

The stdio wrapper endpoints serve agents that run MCP servers locally (over stdin and stdout). A small wrapper process asks the gateway about each message instead of the gateway sitting on the network path. Usage (decided 24 Nov 2026, matching the Add upstream screen): create an upstream of kind mcp\_local, then start the server through the wrapper with `npx @vetoflux/wrap --upstream <name> -- <server command>`, with VETOFLUX\_API\_KEY and VETOFLUX\_URL set as for remote calls. The server keeps its own secrets on the customer's machine; Vetoflux stores no credential for it.

Readiness fails when Redis or the Policy Engine is down, but not when Kafka is down: events are spooled to disk. If the spool fills, write tools are refused ("no record, no write").

### Decision codes for MCP calls

A tool call that Vetoflux stops still returns HTTP 200, because MCP is JSON-RPC: the decision is in the `error` member.

| JSON-RPC code | `error.data.code` | Meaning | What the agent should do |
| --- | --- | --- | --- |
| -32001 | `VF_POLICY_BLOCKED` | A rule blocked the call | Do not retry the same call |
| -32002 | `VF_APPROVAL_PENDING` | Waiting for a person | Poll the ticket; once approved, retry with the approval ID within 15 minutes |
| -32003 | `VF_BUDGET_EXCEEDED` | Agent, session or workspace budget used up | Stop until error.data.resets\_at; daily budgets reset at midnight in the workspace time zone |
| -32004 | `VF_LOOP_DETECTED` | Same call repeated too often | Change approach |
| -32005 | `VF_TOOL_HELD` | New or changed tool, awaiting review | Wait for an admin |
| -32006 | `VF_APPROVAL_REJECTED` | A person rejected the call | Do not retry |
| -32007 | VF\_CALL\_LIMIT\_REACHED | Agent's daily call limit (max\_calls\_per\_day) reached | Stop until midnight in the workspace time zone (error.data.resets\_at gives the exact time) |
| -32008 | VF\_TOOL\_DISABLED | An admin turned this tool off for every agent | Do not retry; tell the user |

Errors common to every gateway request, not repeated per row: 401 `VF_KEY_INVALID`, 400 `VF_VALIDATION_FAILED`, 429 `VF_RATE_LIMITED`, 503 `VF_GATEWAY_UNAVAILABLE`.

### LLM proxy: sessions, streaming and limits

Model calls get money budgets and PII protection only when they go through `/v1/chat/completions`. The request and reply follow the OpenAI Chat Completions format; S1 translates to Anthropic and Gemini behind the scenes, so one client works with every granted provider.

**Request headers**

| Header | Required | Meaning |
| --- | --- | --- |
| `Authorization: Bearer vf_live_…` | Yes | The agent key, not the provider key. The provider key stays in Vetoflux |
| `x-vetoflux-session` | Recommended | The same session ID the agent sends on MCP calls. Lets S1 restore placeholders that came from tool results, and counts the call against the session budget. Without it the call is a one-off session |

**What S1 changes before forwarding**

- `model` must be in the agent's grant (`allowed_models`, or any priced model when the list is empty).
- `max_tokens` is set to the grant's `max_output_tokens` (4096 when unset) when missing, and cut down to it when larger. The worst-case cost is reserved from this value, so a stream is never stopped part-way for budget.
- PII in `messages` is replaced with session placeholders. The provider only ever sees `[EMAIL_1]`.
- With `stream: true`, S1 always asks the provider for usage in the last chunk, even if the client did not, so the real cost can be settled.

**Streaming (`stream: true`)**

The reply is `text/event-stream`, chunk for chunk in the OpenAI format. Placeholders are restored in `choices[].delta.content` as the stream passes (unless the workspace turned `restore_llm_replies` off); a placeholder split over two chunks is held back for a few milliseconds and sent whole. Placeholders inside `delta.tool_calls` are never restored here. The last data chunk before `[DONE]` carries `usage` plus a `vetoflux` object:

```json
data: {"id":"chatcmpl-9xY2","object":"chat.completion.chunk","choices":[],
       "usage":{"prompt_tokens":812,"completion_tokens":164,"total_tokens":976},
       "vetoflux":{"request_id":"0193f1c0-1a2b-7c3d-8e4f-5a6b7c8d9e10","cost_micros":1460,
                   "reserved_micros":7650,"placeholders_restored":2,"budget_left_micros":18540000}}

data: [DONE]
```

If the provider fails mid-stream, S1 sends one `data:` chunk with an `error` object (`VF_PROVIDER_ERROR`) and then `[DONE]`; cost is settled from the tokens already received. If the client disconnects, S1 stops reading from the provider and settles the same way.

**Errors** (OpenAI style: `{"error":{"message","type":"vetoflux_error","code"}}`, plus `x-vetoflux-request-id`)

| Status | `code` | When |
| --- | --- | --- |
| 403 | `VF_UPSTREAM_NOT_GRANTED` | The agent has no LLM provider granted |
| 403 | `VF_MODEL_NOT_GRANTED` | The model is not in the grant, or has no price row |
| 403 | `VF_POLICY_BLOCKED` | A rule blocked the prompt (for example a secret in the messages) |
| 429 | `VF_BUDGET_EXCEEDED` | The reservation does not fit the agent, session or workspace budget |
| 429 | `VF_CALL_LIMIT_REACHED` | The agent's daily call limit is reached |
| 502 | `VF_PROVIDER_ERROR` | The provider returned an error; its status and message are in `error.data` |
| 504 | `VF_PROVIDER_TIMEOUT` | No first token within 60 s |

**Agents that call their model directly** still get every MCP protection, but no money budget: their daily limit is `max_calls_per_day`, counted over tool calls. There is no endpoint to restore placeholders outside a guarded call in v1.

## S4 Control Plane API · 1 Identity and workspaces

The Control Plane (TypeScript, NestJS) is the API behind the dashboard and the only public API for people: 93 endpoints in four parts, all under `{api_url}/api/v1`. Part 1 covers sign-in (password and Google), password reset, email-first sign-up, profile, workspaces, search, members, invites and notifications (27 endpoints).

Paths below are relative to `/api/v1`; `{ws}` is the workspace ID (`ws_…`). Every row also returns the common errors from Conventions (401, 403, 400, 429, 500).

| Area | Endpoint | Method and path | Success | Error |
| --- | --- | --- | --- | --- |
| Auth | Start sign-up | `POST /auth/signup/start` | 202 an email is on its way (the same answer whether or not the email has an account) | 429 `VF_RATE_LIMITED` (3 per hour per email) |
| Auth | Complete sign-up | `POST /auth/signup/complete` | 201 account created and signed in: access token + refresh cookie (password at least 12 characters) | 400 `VF_TOKEN_INVALID` expired or used; 409 `VF_CONFLICT` an account was created for this email meanwhile |
| Auth | Sign in | `POST /auth/login` | 200 access token + refresh cookie | 401 `VF_INVALID_CREDENTIALS` |
| Auth | Start Google sign-in | `GET /auth/google/start?return_to=…` | 302 to Google, state in a signed cookie | 400 `VF_VALIDATION_FAILED` bad return path |
| Auth | Google sign-in callback | `GET /auth/google/callback` | 302 to the app, refresh cookie set | 400 `VF_OAUTH_STATE_INVALID`; 400 `VF_OAUTH_EMAIL_UNVERIFIED` Google has not verified the email (added 8 Dec 2026, spec s4-sign-in Q8) |
| Auth | Refresh session | `POST /auth/refresh` | 200 new access token | 401 `VF_REFRESH_REUSED` (whole token family revoked) |
| Auth | Sign out | `POST /auth/logout` | 204 | 401 `VF_UNAUTHENTICATED` |
| Auth | Forgot password | `POST /auth/password/forgot` | 202 always, reset link valid 30 minutes | 429 `VF_RATE_LIMITED` (3 per hour) |
| Auth | Reset password | `POST /auth/password/reset` | 200 password changed, other sessions revoked | 400 `VF_TOKEN_INVALID` expired or used |
| Auth | Get current user | `GET /me` | 200 user + workspaces and roles | 401 `VF_TOKEN_EXPIRED` |
| Auth | Update my profile | `PATCH /me` | 200 display name changed | 409 `VF_VERSION_CONFLICT` |
| Workspaces | Create workspace | `POST /workspaces` | 201 workspace, caller is owner | 409 `VF_CONFLICT` slug taken; 429 `VF_RATE_LIMITED` (10 workspaces created per user) |
| Workspaces | List my workspaces | `GET /workspaces` | 200 page of workspaces | 400 `VF_VALIDATION_FAILED` invalid cursor |
| Workspaces | Get workspace | `GET /workspaces/{ws}` | 200 workspace and settings | 403 `VF_FORBIDDEN` not a member (404 `VF_NOT_FOUND` only for a malformed id) |
| Workspaces | Update workspace settings | `PATCH /workspaces/{ws}` | 200 updated (name, time zone, fail modes, audit retention, workspace daily budget, restore\_llm\_replies; the slug can't change); publishes a new gateway config | 409 `VF_VERSION_CONFLICT` |
| Workspaces | Archive workspace | `DELETE /workspaces/{ws}` | 202 archive started | 403 `VF_FORBIDDEN` owners only |
| Workspaces | Search the workspace | `GET /workspaces/{ws}/search?q=…` | 200 agents, upstreams, tools, rules, or a call by request ID | 400 `VF_VALIDATION_FAILED` query under 2 characters |
| Members | List members | `GET /workspaces/{ws}/members` | 200 members and roles | 403 `VF_FORBIDDEN` not a member |
| Members | Change member role | `PATCH /workspaces/{ws}/members/{member_id}` | 200 role changed | 409 `VF_LAST_OWNER` |
| Members | Remove member | `DELETE /workspaces/{ws}/members/{member_id}` | 204 | 404 `VF_NOT_FOUND` |
| Invites | List invites | `GET /workspaces/{ws}/invites?status=open` | 200 invites | 403 `VF_FORBIDDEN` owners and admins only |
| Invites | Invite a teammate | `POST /workspaces/{ws}/invites` | 201 invite emailed (role admin, approver or viewer; owner is only given by changing a member's role; never returns the token) | 409 `VF_CONFLICT` unexpired open invite or already a member; 429 `VF_RATE_LIMITED` (20 per workspace per hour) |
| Invites | Accept invite | `POST /invites/accept` | 200 joined, with the workspace and role (already a member: 200 with the existing role, invite marked accepted) | 410 `VF_INVITE_EXPIRED`; 400 `VF_TOKEN_INVALID` unknown, used or cancelled; 403 `VF_FORBIDDEN` signed in with another email (the invite stays usable) |
| Invites | Cancel invite | `DELETE /workspaces/{ws}/invites/{invite_id}` | 204 | 409 `VF_CONFLICT` already accepted |
| Notifications | List notifications | `GET /workspaces/{ws}/notifications?unread=true` | 200 notifications | 400 `VF_VALIDATION_FAILED` |
| Notifications | Mark notification read | `POST /workspaces/{ws}/notifications/{notification_id}/read` | 204 | 404 `VF_NOT_FOUND` |
| Notifications | Mark all notifications read | `POST /workspaces/{ws}/notifications/read-all` | 200 count marked | 403 `VF_FORBIDDEN` not a member |

Refresh tokens rotate on every use. If an old refresh token is presented again, S4 treats it as stolen and revokes the whole family, which is why the Refresh error example is `VF_REFRESH_REUSED`.

Sign-up is email first (changed 9 Dec 2026, spec s4-sign-in; replaces Sign up, Verify email and Resend verification email). Start sign-up takes only an email and always answers 202, so it never reveals whether an account exists: a new address gets a one-time link to finish creating the account, an existing one gets a "you already have an account" email. The password is chosen on the page the link opens, and Complete sign-up creates the account already verified. No account ever exists with an unproven email, so nobody can claim someone else's address first, and there is no unverified state to restrict.

Reset and sign-up links carry a one-time token; only its hash is stored (`user_action_tokens` for reset, `signup_requests` for sign-up). The sign-up token travels in the link's fragment (`/signup/complete#token=…`), which browsers never send to a server. Emails are queued in `email_outbox` and sent by a background worker in S4, so a slow mail provider never slows the API.

## S4 Control Plane API · 2 Agents, keys, upstreams and tools

Part 2 sets up what an agent may reach: 24 endpoints. Any change here publishes a new config bundle to the gateway's Redis within about 5 seconds, so the gateway never calls S4 on the hot path.

- **Agents**: each AI application, with its budgets and loop limits.
- **Keys**: the `vf_live_` keys an agent uses. The full key is returned once; at most two are active, so keys rotate without downtime.
- **Grants**: which upstreams, and which tools on them, an agent may reach. A grant only opens access; rules can still block or require approval.
- **Upstreams**: MCP servers and LLM providers, with credentials encrypted under a KMS-wrapped data key.
- **Tools**: tools discovered on each upstream, their security labels, and every version of their definition (fingerprints) for rug-pull detection.

| Area | Endpoint | Method and path | Success | Error |
| --- | --- | --- | --- | --- |
| Agents | Create agent | `POST /workspaces/{ws}/agents` | 201 agent | 409 `VF_CONFLICT` name used |
| Agents | List agents | `GET /workspaces/{ws}/agents?status=active` | 200 page of agents | 400 `VF_VALIDATION_FAILED` |
| Agents | Get agent | `GET /workspaces/{ws}/agents/{agent_id}` | 200 agent and budgets | 404 `VF_NOT_FOUND` |
| Agents | Update agent | `PATCH /workspaces/{ws}/agents/{agent_id}` | 200 updated | 409 `VF_VERSION_CONFLICT` |
| Agents | Archive agent | `DELETE /workspaces/{ws}/agents/{agent_id}` | 200 archived, keys revoked, pending approvals cancelled | 409 `VF_CONFLICT` already archived |
| Keys | Create agent key | `POST /workspaces/{ws}/agents/{agent_id}/keys` | 201 full key shown once | 409 `VF_KEY_LIMIT` two active keys |
| Keys | List agent keys | `GET /workspaces/{ws}/agents/{agent_id}/keys` | 200 prefixes and last-used times | 404 `VF_NOT_FOUND` |
| Keys | Revoke agent key | `POST /workspaces/{ws}/keys/{key_id}/revoke` | 200 revoked | 409 `VF_CONFLICT` already revoked |
| Grants | Set agent grant | `PUT /workspaces/{ws}/agents/{agent_id}/grants/{upstream_id}` | 200 grant (`tool_scope`: `all` or `listed`) | 422 `VF_VALIDATION_FAILED` unknown tool |
| Grants | Remove agent grant | `DELETE /workspaces/{ws}/agents/{agent_id}/grants/{upstream_id}` | 204 | 404 `VF_NOT_FOUND` |
| Model prices | List model prices | GET /workspaces/{ws}/model-prices | 200 current price per provider and model, with price\_version | 400 VF\_VALIDATION\_FAILED (unknown provider filter) |
| Upstreams | Add upstream | `POST /workspaces/{ws}/upstreams` | 201 upstream | 422 `VF_UPSTREAM_UNREACHABLE` |
| Upstreams | Test upstream connection | POST /workspaces/{ws}/upstreams/test | 200 reachable, with tool count and time taken; nothing is saved and the credential is dropped after the test | 422 VF\_UPSTREAM\_UNREACHABLE or VF\_CREDENTIAL\_REJECTED |
| Upstreams | List upstreams | `GET /workspaces/{ws}/upstreams?kind=mcp_remote` | 200 upstreams | 400 `VF_VALIDATION_FAILED` |
| Upstreams | Get upstream | `GET /workspaces/{ws}/upstreams/{upstream_id}` | 200 upstream, with the current credential's version and last 4 characters (never the credential) and the agents that have a grant | 404 `VF_NOT_FOUND` |
| Upstreams | Update upstream | `PATCH /workspaces/{ws}/upstreams/{upstream_id}` | 200 updated | 409 `VF_VERSION_CONFLICT` |
| Upstreams | Archive upstream | `DELETE /workspaces/{ws}/upstreams/{upstream_id}` | 200 archived | 409 `VF_IN_USE` still granted |
| Upstreams | Rotate upstream credential | `POST /workspaces/{ws}/upstreams/{upstream_id}/credentials` | 201 new credential active | 422 `VF_CREDENTIAL_REJECTED` |
| Upstreams | Sync tools now | `POST /workspaces/{ws}/upstreams/{upstream_id}/sync-tools` | 200 counts: added, changed and held, removed | 422 `VF_UPSTREAM_UNREACHABLE` |
| Tools | List tools | `GET /workspaces/{ws}/tools?upstream_id=…&status=held` | 200 tools | 400 `VF_VALIDATION_FAILED` |
| Tools | Get tool | `GET /workspaces/{ws}/tools/{tool_id}` | 200 tool and labels | 404 `VF_NOT_FOUND` |
| Tools | Update tool labels | `PATCH /workspaces/{ws}/tools/{tool_id}` | 200 labels or status saved (status active or disabled; held is set only by Vetoflux, after a definition change or for a new tool until its first review) | 409 `VF_VERSION_CONFLICT` |
| Tools | List tool definition versions | `GET /workspaces/{ws}/tools/{tool_id}/fingerprints` | 200 versions with review status | 404 `VF_NOT_FOUND` |
| Tools | Approve tool definition | `POST /workspaces/{ws}/tools/{tool_id}/fingerprints/{fingerprint_id}/approve` | 200 approved, tool active again | 409 `VF_ALREADY_REVIEWED` |
| Tools | Reject tool definition | `POST /workspaces/{ws}/tools/{tool_id}/fingerprints/{fingerprint_id}/reject` | 200 rejected, tool stays held | 409 `VF_ALREADY_REVIEWED` |

The tool labels (`reads_private`, `reads_untrusted`, `sends_external`, `writes_data`, `can_receive_pii`) are what the Policy Engine uses for taint tracking. When a sync finds a changed definition, S4 asks S2 `ScanToolDefinition` and the tool is held until someone approves it.

Agent limits live on the agent: `daily_budget_micros`, `session_budget_micros` (per conversation, so per end user), `max_identical_calls` and `loop_window_seconds` for loops, and `max_calls_per_minute` (default 600) for the gateway rate limit. Pausing is `PATCH` with `status: paused`; the gateway blocks the agent's calls within about 5 seconds.

**LLM fields.** The grant body for an `llm_provider` upstream takes `allowed_models` (array, empty = every priced model of that provider) and `max_output_tokens` (1–200000, null = 4096); `tool_scope` must be `all` there. Agents take `max_calls_per_day` (null = no cap), the only daily limit for agents whose model calls skip the proxy. Workspace settings take `restore_llm_replies` (default `true`). `GET /workspaces/{ws}/model-prices` lists the prices S1 reserves with, so the UI can show the cost of a model before it is granted.

## S4 Control Plane API · 3 Policies and approvals

Part 3 holds the rules and the people who approve calls: 21 endpoints. A workspace has numbered policy versions; one editable **draft** at a time, **published** versions never change, and the workspace points at the active one.

Policy life cycle: create draft → edit rules → validate (S4 calls S2 `ValidatePolicy`) → optionally replay against recorded traffic (part 4) → publish. Rollback points the workspace back at an older version. Each rule is a CEL expression with an action: `allow`, `block`, `require_approval` or `log_only`; the strictest match wins.

Rule conditions can use these fields (added in the sync review, 19 Nov 2026). Values are what the gateway sees after PII is replaced, so a condition never reads a real email or card number.

| Field | Type | Meaning |
| --- | --- | --- |
| agent.name, agent.environment | string | The calling agent; environment is production, staging or development |
| call.kind | string | tool or model |
| tool.name, tool.upstream | string | Tool and upstream name (tool calls) |
| tool.reads\_private, tool.reads\_untrusted, tool.sends\_external, tool.writes\_data, tool.can\_receive\_pii | bool | The tool’s labels |
| args.\<name> | any | The call’s arguments, with placeholders such as \[EMAIL\_1\] |
| session.id, session.read\_private, session.read\_untrusted | string, bool | The conversation (x-vetoflux-session) and whether it has already read private data or outside content |
| pii.found, pii.kinds | bool, list | PII found in the arguments or prompt; kinds such as EMAIL, PHONE, CARD, IN\_PAN, IN\_AADHAAR |
| model.provider, model.name | string | Model calls only |
| cost.estimate\_usd | double | Model calls only: the worst-case cost the gateway reserves (prompt plus max output tokens) |
| sql.statement(q), sql.has\_where(q), sql.tables(q) | functions | SQL helpers for a query argument |

A field that does not apply to a call (for example model.name on a tool call) is empty, so a rule about models never matches a tool call.

The approval endpoints are served by S4 on behalf of the Approval Service (S3), so the dashboard has one API.

| Area | Endpoint | Method and path | Success | Error |
| --- | --- | --- | --- | --- |
| Policies | Get active policy | `GET /workspaces/{ws}/policies/active` | 200 active version and rules | 404 `VF_NOT_FOUND` nothing published yet |
| Policies | List policy versions | `GET /workspaces/{ws}/policies/versions` | 200 versions | 400 `VF_VALIDATION_FAILED` limit too large |
| Policies | Get policy version | `GET /workspaces/{ws}/policies/versions/{version_no}` | 200 version and rules | 404 `VF_NOT_FOUND` |
| Policies | Create draft | `POST /workspaces/{ws}/policies/draft` | 201 draft (copy of the active version by default) | 409 `VF_DRAFT_EXISTS` |
| Policies | Update draft rules | `PUT /workspaces/{ws}/policies/draft` | 200 draft saved | 409 `VF_VERSION_CONFLICT` |
| Policies | Validate draft | `POST /workspaces/{ws}/policies/draft/validate` | 200 draft valid, with warnings such as an approval route that has no group (the default group will decide) | 422 `VF_RULE_INVALID` rule does not compile |
| Policies | Test draft on a sample call | `POST /workspaces/{ws}/policies/draft/test` | 200 verdict, deciding rule, route for one made-up call | 422 `VF_DRAFT_NOT_VALIDATED` |
| Policies | Publish draft | `POST /workspaces/{ws}/policies/draft/publish` | 200 published | 422 `VF_DRAFT_NOT_VALIDATED` |
| Policies | Discard draft | `DELETE /workspaces/{ws}/policies/draft` | 204 | 404 `VF_NOT_FOUND` no draft |
| Policies | Roll back to a version | `POST /workspaces/{ws}/policies/versions/{version_no}/rollback` | 200 rolled back | 409 `VF_CONFLICT` already active |
| Policies | List rule templates | `GET /rule-templates?category=sql` | 200 templates | 400 `VF_VALIDATION_FAILED` unknown category |
| Approvals | List approvals | `GET /workspaces/{ws}/approvals?status=pending` | 200 pending approvals | 400 `VF_VALIDATION_FAILED` |
| Approvals | Get approval | `GET /workspaces/{ws}/approvals/{approval_id}` | 200 approval, votes, redacted arguments | 404 `VF_NOT_FOUND` |
| Approvals | Decide approval | `POST /workspaces/{ws}/approvals/{approval_id}/decision` | 200 approved | 409 `VF_ALREADY_DECIDED` |
| Approver groups | List approver groups | `GET /workspaces/{ws}/approver-groups` | 200 groups | 403 `VF_FORBIDDEN` |
| Approver groups | Create approver group | `POST /workspaces/{ws}/approver-groups` | 201 group | 409 `VF_CONFLICT` route exists |
| Approver groups | Update approver group | `PATCH /workspaces/{ws}/approver-groups/{group_id}` | 200 updated | 422 `VF_VALIDATION_FAILED` member lacks approver role |
| Approver groups | Delete approver group | `DELETE /workspaces/{ws}/approver-groups/{group_id}` | 204 | 409 `VF_IN_USE` route used by active rules |
| Slack | Get Slack connection | `GET /workspaces/{ws}/integrations/slack` | 200 connected | 404 `VF_NOT_FOUND` |
| Slack | Start Slack install | `POST /workspaces/{ws}/integrations/slack/install` | 200 install URL | 409 `VF_CONFLICT` already connected |
| Slack | Disconnect Slack | `DELETE /workspaces/{ws}/integrations/slack` | 204 | 404 `VF_NOT_FOUND` |

A vote from the dashboard counts the same as a click in Slack. The voter must be in the approval's group and hold the approver, admin or owner role; each person votes once, and any reject ends the approval.

## S4 Control Plane API · 4 Audit and insights

Part 4 is read-mostly: 21 endpoints. S4 serves them for the dashboard and forwards the work to the services that own the data: audit to the Audit Ledger (S5, Postgres), charts and replay to Insights (S6, ClickHouse). Arguments in every response are placeholders only.

- **Audit**: the tamper-evident record of every decision. An integrity check recomputes the hash chain and compares it with the signed checkpoints in S3 object-lock storage; `result` is `ok` or the first problem (`hash_mismatch`, `gap`, `checkpoint_mismatch`, `signature_invalid`, `object_mismatch`).
- **Insights**: calls, latency, costs, rule activity and a live feed a few seconds behind real time.
- **Alerts**: rules that raise in-app and Slack alerts; `threshold` is a count, a percentage or milliseconds depending on `kind`.
- **Policy replay**: runs recorded tool calls (up to 30 days back) through the Policy Engine with a validated draft and shows what would change.

| Area | Endpoint | Method and path | Success | Error |
| --- | --- | --- | --- | --- |
| Audit | List audit events | `GET /workspaces/{ws}/audit/events?from=…&to=…`&agent\_id=…&tool\_name=…&outcome=…&event\_type=…&cursor=… | 200 events, newest first | 400 `VF_RANGE_TOO_LARGE` (over 31 days) |
| Audit | Get everything about one call | `GET /workspaces/{ws}/audit/requests/{request_id}` | 200 decision and approval events in order | 404 `VF_NOT_FOUND` |
| Audit | List integrity checks | `GET /workspaces/{ws}/audit/verifications` | 200 past checks, scheduled and manual, plus chain: status (active or halted), halted\_reason, last\_seq, last\_checkpoint\_at | 400 `VF_VALIDATION_FAILED` limit too large |
| Audit | Start integrity check | `POST /workspaces/{ws}/audit/verifications` | 202 check running | 409 `VF_VERIFY_RUNNING` |
| Audit | Get integrity check result | `GET /workspaces/{ws}/audit/verifications/{verification_id}` | 200 `result: ok` | 404 `VF_NOT_FOUND` |
| Audit | List audit exports | `GET /workspaces/{ws}/audit/exports` | 200 past exports with download links | 400 `VF_VALIDATION_FAILED` invalid cursor |
| Audit | Start audit export | `POST /workspaces/{ws}/audit/exports` | 202 export queued | 422 `VF_RANGE_UNAVAILABLE` outside retention |
| Audit | Get audit export | `GET /workspaces/{ws}/audit/exports/{export_id}` | 200 done, with SHA-256 and download link; the bundle holds the events, the signed checkpoints for the range, the public key and the integrity result | 200 `status: failed`, `VF_VERIFY_FAILED` |
| Insights | Calls over time | `GET /workspaces/{ws}/insights/calls?interval=hour&group_by=outcome` | 200 series | 400 `VF_VALIDATION_FAILED` interval too fine |
| Insights | Latency percentiles | `GET /workspaces/{ws}/insights/latency?group_by=upstream` | 200 percentiles | 400 `VF_VALIDATION_FAILED` |
| Insights | Costs | `GET /workspaces/{ws}/insights/costs?group_by=agent` | 200 spend in micros and tokens | 400 `VF_VALIDATION_FAILED` from after to |
| Insights | Rule activity | `GET /workspaces/{ws}/insights/rules` | 200 top rules and tools | 422 `VF_RANGE_UNAVAILABLE` beyond 13 months |
| Insights | Personal data found | `GET /workspaces/{ws}/insights/detections?group_by=kind` (or agent) | 200 counts per day per kind (email, phone, card, PAN, Aadhaar), and the agents and tools they came through | 422 `VF_RANGE_UNAVAILABLE` beyond 13 months |
| Insights | Live call feed | `GET /workspaces/{ws}/insights/live?outcome=…&agent_id=…&tool_name=…` | 200 latest calls; poll every 5 s with `after` | 400 `VF_VALIDATION_FAILED` |
| Alerts | List alert rules | `GET /workspaces/{ws}/alert-rules` | 200 rules | 403 `VF_FORBIDDEN` |
| Alerts | Create alert rule | `POST /workspaces/{ws}/alert-rules` | 201 rule; the body also takes notify\_slack\_channel\_id (null = no Slack post) and notify\_email (owners and admins) | 422 `VF_VALIDATION_FAILED` threshold out of range |
| Alerts | Update alert rule | `PATCH /workspaces/{ws}/alert-rules/{alert_rule_id}` | 200 updated (also mutes with `is_enabled: false`) | 409 `VF_VERSION_CONFLICT` |
| Alerts | Delete alert rule | `DELETE /workspaces/{ws}/alert-rules/{alert_rule_id}` | 204 | 409 `VF_BUILTIN_RULE` |
| Alerts | List alerts | `GET /workspaces/{ws}/alerts?state=raised` | 200 open alerts | 400 `VF_VALIDATION_FAILED` |
| Replay | Start replay | `POST /workspaces/{ws}/replays` | 202 queued; body: draft version, from, to (plan limit 7 or 30 days), call\_kinds (tool, model; default both), agent\_ids, tool\_names. Also 409 VF\_REPLAY\_RUNNING if this draft already has one queued or running | 422 `VF_DRAFT_NOT_VALIDATED` |
| Replay | Get replay result | `GET /workspaces/{ws}/replays/{replay_id}` | 200 totals: total and evaluated calls, newly blocked, newly held (needs approval), newly allowed, unchanged, not comparable | 404 `VF_NOT_FOUND` |
| Replay | Get replay samples | `GET /workspaces/{ws}/replays/{replay_id}/samples?change=newly_blocked` (or newly\_needs\_approval, newly\_allowed) | 200 up to 200 example calls | 409 `VF_REPLAY_NOT_DONE` |

Alert rule kinds: `block_burst`, `tool_changed`, `budget_near_limit`, `loop_spike`, `error_spike`, `latency_spike`. Alerts resolve on their own when the metric drops back; there is no manual resolve, only muting the rule.

Export and replay are long jobs, so both follow the same pattern: POST returns `202` with an ID, then GET that ID until `status` is `done` or `failed`. A failed job is a normal `200` with an `error` object, which is why the export's Error example is a 200.

## Internal HTTP APIs

Four HTTP endpoints exist only between services, or between Slack and Vetoflux. Service-to-service calls use mTLS plus `x-vf-service-token`; the two Slack endpoints are public but verified with Slack's signature, timestamp and a one-time nonce.

| Owner | Endpoint | Caller | Method and path | Success | Error |
| --- | --- | --- | --- | --- | --- |
| S4 Control Plane | Get compiled policy version | S2 (first time it sees a version), S6 (replay) | `GET {control_internal_url}/internal/policies/{policy_version_id}` | 200 compiled bundle (Protobuf), cached forever | 409 `VF_DRAFT_NOT_VALIDATED` |
| S3 Approval Service | Slack interaction (button click) | Slack | `POST {approvals_url}/slack/interactions` (form-encoded) | 200 empty, within Slack's 3 s limit | 401 `VF_SLACK_SIGNATURE_INVALID` |
| S3 Approval Service | Slack OAuth callback | Slack (browser redirect) | `GET {approvals_url}/slack/oauth/callback?code=…&state=…` | 302 to the dashboard, `slack=connected` | 400 `VF_OAUTH_STATE_INVALID` |
| S6 Insights | Today's settled spend per agent | S1 `rebuild-budgets` job after a Redis loss | `GET {insights_internal_url}/internal/budgets/today?workspace_id=…` | 200 spent micros per agent | 503 `VF_DEPENDENCY_UNAVAILABLE` |

Policy versions never change once compiled, so the bundle is served with `Cache-Control: immutable`. After a Slack click, S3 records the vote, decides the approval if enough votes are in, sets `apr:v1:done` in Redis to wake the waiting gateway, and updates the card.

The read APIs of S3, S5 and S6 mirror the public S4 paths under `/internal/...` and are documented by the S4 tables above.

## gRPC contracts

Two services are called over gRPC because they sit on the gateway's hot path, where typed contracts and low overhead matter: the Policy Engine (S2, Python) and the Approval Service (S3, TypeScript). Seven methods in total, defined in `policy_engine.proto` and `approvals.proto`, published in Postman Spec Hub as PROTOBUF 3.

**Every call carries metadata:** `x-vf-service-token`, `x-vf-workspace-id` (must match the body), `x-vf-request-id` and `traceparent`, over mTLS. **Errors** use standard gRPC status codes with `google.rpc.ErrorInfo { reason: "VF_…", domain: "vetoflux.dev" }`. A BLOCK verdict is a normal response, not an error.

### S2 `vetoflux.policy.v1.PolicyEngine`

| Method | Caller | Deadline | What it does | Success example | Error example |
| --- | --- | --- | --- | --- | --- |
| `Evaluate` | S1 every call; S6 in `REPLAY` mode | 50 ms | Runs the policy's CEL rules, session taint checks and SQL analysis; returns verdict, matched rules, PII spans | `REQUIRE_APPROVAL` for `stripe_refund`, rule `refund-over-1000`, route `finance` | `NOT_FOUND` `VF_POLICY_VERSION_UNKNOWN` |
| `Scan` | S1 on results, prompts and replies | 50 ms | Finds PII, secrets and injection signals; returns spans only | `EMAIL` and `IN_PAN` detections | `RESOURCE_EXHAUSTED` `VF_PAYLOAD_TOO_LARGE` (over 4 MB) |
| `ValidatePolicy` | S4 on Validate draft | 5 s | Compiles a draft; compile errors come back as `valid: false` | `valid: true` + compiled bundle and hash | `INVALID_ARGUMENT` `VF_TOO_MANY_RULES` (over 500) |
| `ScanToolDefinition` | S4 on tool sync | 2 s | Looks for hidden instructions in a tool's description and suggests labels | `INSTRUCTION_IN_DESCRIPTION`, severity `HIGH` | `INVALID_ARGUMENT` `VF_VALIDATION_FAILED` (schema not JSON) |

If `Evaluate` or `Scan` misses its deadline or S2 is unavailable, the gateway applies the workspace fail mode: write tools closed, read tools open by default.

### S3 `vetoflux.approvals.v1.Approvals`

| Method | Caller | Deadline | What it does | Success example | Error example |
| --- | --- | --- | --- | --- | --- |
| `CreateApproval` | S1 when the verdict is `REQUIRE_APPROVAL` | 300 ms | Creates the approval and queues the Slack card; idempotent on workspace + request ID | `PENDING`, `created: true`, hold deadline 2 minutes | `FAILED_PRECONDITION` `VF_NO_APPROVAL_CHANNEL` |
| `GetApproval` | S1 when a Redis wake-up may have been missed; agent ticket endpoint | 100 ms | Reads the current state | `APPROVED` with `retry_until` | `NOT_FOUND` `VF_NOT_FOUND` |
| `ConsumeApproval` | S1 when an agent retries after a late approval | 100 ms | Allows the retry once, if the arguments fingerprint matches and it is before `retry_until` | `allowed: true` | `FAILED_PRECONDITION` `VF_APPROVAL_FINGERPRINT_MISMATCH` |

If S3 is unavailable, calls that need approval are blocked with `VF_APPROVAL_UNAVAILABLE`; they are never let through.

### Calling them from Postman

Postman cannot generate a collection from a protobuf spec, and gRPC requests cannot hold saved examples. To try a method: **New → gRPC**, choose the spec as the service definition, pick the method and use the example message from the proto comments.

## Async events (Kafka)

Everything that does not need an answer right away travels as Kafka events, so the hot path never waits for audit or analytics. Events use a Protobuf envelope, are keyed by `workspace_id` (one workspace's events stay in order) and are written through an outbox, or the gateway's disk spool, so none are lost. Full schemas are in the Database Design doc, Events tab.

| Topic | Event types | Producers | Consumers | Partitions | Retention |
| --- | --- | --- | --- | --- | --- |
| `vf.decisions.v1` | `decision.recorded` | S1 | S5, S6 | 12 | 30 days |
| `vf.usage.v1` | `usage.recorded` | S1 | S6, S4 (`last_used_at`) | 6 | 7 days |
| `vf.approvals.v1` | `approval.created`, `.notified`, `.approved`, `.rejected`, `.expired`, `.cancelled` | S3 | S5, S6 | 3 | 30 days |
| `vf.tool-changes.v1` | `tool.discovered`, `.definition_changed`, `.approved`, `.rejected`, `.removed` | S1, S4 | S5, S6, S4 | 3 | 30 days |
| `vf.config-changes.v1` | `agent.*`, `key.*`, `upstream.*`, `credential.rotated`, `policy.*`, `membership.*`, `workspace.settings_changed` | S4 | S5, S6, S3 | 3 | 30 days |
| `vf.alerts.v1` | `alert.raised`, `alert.resolved` | S6 | S4 | 3 | 7 days |
| `<topic>.dlq` | Any, unchanged, with error headers | Any consumer | Manual review | 1 | 14 days |

A breaking change gets a new topic (`vf.decisions.v2`), not a changed one.

## Where the API docs live

| What | Where | Count |
| --- | --- | --- |
| Gateway API | Postman collection "Vetoflux · S1 Gateway API (public)" | 11 requests |
| Control Plane API | Four Postman collections "Vetoflux · S4 Control Plane API · 1–4" | 28 + 23 + 21 + 21 requests |
| Internal HTTP | Postman collection "Vetoflux · Internal service APIs" | 4 requests |
| gRPC | Postman Spec Hub: "Vetoflux · S2 Policy Engine gRPC", "Vetoflux · S3 Approvals gRPC" | 7 methods |
| Environments | Postman: Vetoflux · Local, Staging, Production | 3 |
| Source of truth in the repo | `packages/contracts/proto` (gRPC), `packages/contracts/asyncapi/events.v1.yaml` (Kafka, still to write) | — |

Every HTTP request and gRPC method has exactly one Success and one Error example. All are in the Vetoflux Postman workspace.

### Open questions

- [ ] Write the AsyncAPI 3.0 file for the six topics and publish it to Spec Hub next to the gRPC specs.
- [ ] Should the public Control Plane API also be published as an OpenAPI 3.1 spec (generated from the NestJS code with @nestjs/swagger) so customers get a Swagger page?
- [ ] Rate limits per agent key and per user are not yet fixed numbers; the docs only name `VF_RATE_LIMITED`. Fixed so far (9 Dec 2026): 3 sign-up starts per hour per email, 20 invites per workspace per hour, 10 workspaces created per user.

## Change log

| Date | Change | Why |
| --- | --- | --- |
| 2026-11-18 | Added 13 endpoints: forgot and reset password, verify and resend email, Google sign-in start and callback, update profile, list invites, mark all notifications read, workspace search, test draft on a sample call, list integrity checks, list audit exports | Align the API with the UI/UX plan, the database (Google logins, email verification) and modules M4 and M12 |
| 2026-11-18 | Added `daily_budget_micros` to workspace settings and `max_calls_per_minute` to agents; `agent_id` and `tool_name` filters on the live feed; `tool_changed` alert kind documented; no manual alert resolve | Align with module M7 and the S6 alert design |
| 2026-11-18 | Added the Roles table | Admins manage members; viewers can start exports and integrity checks |
| 2026-11-19 | LLM proxy: x-vetoflux-session on model calls, streaming behaviour, max\_tokens cap, final usage chunk, OpenAI-style error table (VF\_MODEL\_NOT\_GRANTED, VF\_PROVIDER\_ERROR, VF\_PROVIDER\_TIMEOUT); VF\_CALL\_LIMIT\_REACHED (-32007); grant fields allowed\_models and max\_output\_tokens; agent max\_calls\_per\_day; workspace restore\_llm\_replies; GET model-prices | Make cost caps and streamed PII restore explicit, and give agents without the proxy a real daily limit (Database Design and Module plan section 11) |
| 2026-12-09 | Email-first sign-up: Start sign-up and Complete sign-up replace Sign up, Verify email and Resend verification email (93 endpoints); `VF_EMAIL_NOT_VERIFIED` and `VF_ALREADY_VERIFIED` removed | An account created before its email is proven could be claimed by whoever registered the address first (spec s4-sign-in §13) |
| 2026-12-09 | `mem_` and `inv_` id prefixes (`{member_id}` is a membership id); owner-role rules; Accept invite errors and the already-a-member answer; Get workspace returns 403 to a non-member; `Idempotency-Key` rules; invite and workspace limits | Settled with spec s4-workspaces §12 before building workspaces, members and invites |
