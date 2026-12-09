# Vetoflux — UI/UX Design Plan

Nov 18, 2026 · @Muhammad Nasif

## Summary

The Vetoflux dashboard needs **33 pages**, plus 3 shared system pages, 12 overlays (dialogs and drawers) and 3 surfaces outside the dashboard: the Slack approval card, the message an agent sees when blocked, and emails. **30 pages are MVP**; the other 3 can follow. The design is desktop-first (1440 px); only Approvals gets a narrow layout later.

Every page and action maps to a Control Plane endpoint and a database table; the Alignment section at the end checks each one. The dashboard is one web app for one kind of customer: an engineering team that runs AI agents and wants control over what they do.

Design order: foundations and components first, then the four flows that sell the project in a demo:

1. **Onboarding**: from sign-up to the first protected agent call in under 10 minutes.
2. **Approval**: an agent asks to refund money, a person approves it in Slack, the call runs.
3. **Policy change**: edit a rule, validate it, replay it on last week's traffic, publish.
4. **Investigation**: an alert fires, you open the blocked call, see why, and check the audit trail.

## Users and roles

Four workspace roles exist in the database (`owner`, `admin`, `approver`, `viewer`). The UI shows the same pages to everyone and hides or disables actions the role cannot take, so one design covers all four.

| Person | Role | Comes to the app to | Main pages | Other surfaces |
| --- | --- | --- | --- | --- |
| Platform or security lead | Owner | Set up the workspace, invite the team, decide fail modes and retention | Settings, Members, Policies | Invite email |
| Developer who ships the agent | Admin | Connect upstreams, create agents and keys, write rules, debug blocked calls | Agents, Upstreams, Tools, Policies, Activity | Agent error messages |
| Finance or ops reviewer | Approver | Approve or reject risky calls | Approvals | Slack card (most decisions happen here) |
| Auditor or manager | Viewer | Read activity, costs and the audit trail, export evidence | Home, Insights, Audit | — |

### What each role can do

| Action | Owner | Admin | Approver | Viewer |
| --- | --- | --- | --- | --- |
| See all pages | Yes | Yes | Yes | Yes |
| Decide approvals (if in the approver group) | Yes | Yes | Yes | No |
| Create agents, keys, upstreams; edit tool labels | Yes | Yes | No | No |
| Edit, validate, replay and publish policies | Yes | Yes | No | No |
| Change workspace settings, fail modes | Yes | Yes | No | No |
| Invite members, change roles | Yes | Yes | No | No |
| Archive the workspace, remove the last owner | Owner only | No | No | No |
| Start integrity checks and exports | Yes | Yes | No | Yes |

Confirmed on 2026-11-18: admins can invite and manage members; viewers can start exports and integrity checks. The same table is now the Roles table in the API documentation, so the API enforces exactly what the UI shows.

## Sitemap

The app has seven pages before sign-in and 26 inside one shell, grouped in the sidebar as Start, Monitor, Configure, Analyze and Settings. The groups follow the modules: Monitor for gateway traffic and approvals, Configure for agents, upstreams, tools and policies, Analyze for insights and audit.

&#91;embedded content: Vetoflux sitemap · 33 pages, 28 MVP\]

Configure is the largest group (11 pages) because it holds the set-up work. Overlays, system pages and the Slack card are listed in the inventory below, not in the sitemap.

## Page inventory

Each row is one Figma frame set (desktop 1440, plus its states). Routes are the planned web app URLs; `:ws` is the workspace slug. API names refer to the Postman collections.

### Pages

| ID | Page | Route | Purpose | Main actions | API used | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| P01 | Sign in | `/login` | Get into the app | Sign in with email or Google, forgot password, go to sign up | Sign in, Start Google sign-in | MVP |
| P02 | Sign up | `/signup` | Create an account | Enter only the email, or continue with Google; then "Check your email" (the same message whether or not the email has an account) | Start sign-up, Start Google sign-in | MVP |
| P31 | Forgot password | `/forgot-password` | Ask for a reset link | Enter email; same "check your inbox" message whether or not the account exists | Forgot password | MVP |
| P32 | Reset password | `/reset-password?token=…` | Set a new password from the email link | New password twice; expired-link state with "send a new link" | Reset password | MVP |
| P33 | Create your account | `/signup/complete#token=…` | Finish sign-up from the email link | Name and password (at least 12 characters); opening the page changes nothing, only submitting does. Account already exists (409) → offer sign-in; expired or used link (400) → offer to start again. The token is in the fragment, read once and removed from the address bar; served with `Referrer-Policy: no-referrer`, no third-party scripts | Complete sign-up | MVP |
| P03 | Accept invite | `/invite#token=…` | Join a teammate's workspace | Accept, sign in or sign up first | Accept invite | MVP |
| P04 | Create workspace | `/new` | First workspace after sign-up | Name, slug, time zone | Create workspace | MVP |
| P05 | Get started | `/w/:ws/get-started` | Guided setup to the first protected call | 4 steps: add upstream, label tools, create agent and key, connect; progress is worked out from existing data | Upstreams, Tools, Agents, Keys, Live feed | MVP |
| P06 | Home | `/w/:ws` | Health of the workspace at a glance | Open pending approvals, open alerts, jump to blocked calls | Calls over time, Costs, List approvals, List alerts | MVP |
| P07 | Activity | `/w/:ws/activity` | Live feed of every agent call | Filter by agent, tool, outcome; open a call | Live call feed, List audit events | MVP |
| P08 | Call detail | `/w/:ws/activity/:requestId` | Why one call was allowed, blocked or held | See matched rules, redacted arguments, approval, audit trail | Get everything about one call | MVP |
| P09 | Approvals | `/w/:ws/approvals` | Inbox of calls waiting for a person | Approve, reject, filter by status | List approvals, Decide approval | MVP |
| P10 | Approval detail | `/w/:ws/approvals/:id` | Decide with full context | Approve or reject with a note; see votes and history | Get approval, Decide approval | MVP |
| P11 | Alerts | `/w/:ws/alerts` | Open and resolved alerts, and alert rules (two tabs) | Open the related page, mute or edit a rule (alerts resolve themselves) | List alerts, Alert rules | MVP |
| P12 | Agents | `/w/:ws/agents` | All AI applications in the workspace | Create agent, open one | List agents, Create agent | MVP |
| P13 | Agent detail | `/w/:ws/agents/:id` | Tabs Overview and limits, Keys, Grants, Activity | Edit budgets, loop and rate limits; pause or resume; create or revoke keys; set grants; archive | Agents, Keys, Grants, Live call feed (`agent_id`) | MVP |
| P14 | Upstreams | `/w/:ws/upstreams` | MCP servers and LLM providers | Add upstream, open one | List upstreams | MVP |
| P15 | Add upstream | `/w/:ws/upstreams/new` | Connect a new server step by step | Kind, URL, credential, test, sync tools; a local MCP server takes a name and the wrapper command instead of a URL and credential | Add upstream, Sync tools now | MVP |
| P16 | Upstream detail | `/w/:ws/upstreams/:id` | Tabs Settings, Credential, Tools | Edit, rotate credential, sync, archive | Upstreams, List tools (`upstream_id`) | MVP |
| P17 | Tools | `/w/:ws/tools` | Every tool across upstreams; held tools on top | Filter by upstream, status, label | List tools | MVP |
| P18 | Tool detail | `/w/:ws/tools/:id` | Labels and definition history | Edit labels, compare versions, approve or reject a changed definition | Get tool, Update tool labels, Fingerprints | MVP |
| P19 | Policy | `/w/:ws/policies` | Active rules, what the gateway enforces now | Start a draft, open versions | Get active policy, Rule activity | MVP |
| P20 | Policy editor | `/w/:ws/policies/draft` | Edit the draft's rules | Add rule from template, edit CEL, validate, **test on a sample call**, replay, publish, discard | Draft endpoints, Test draft, Rule templates | MVP |
| P21 | Policy versions | `/w/:ws/policies/versions` | History of published versions | Compare two versions, roll back | List and get versions, Roll back | Later |
| P22 | Replay result | `/w/:ws/policies/replays/:id` | What the draft would change on real traffic | Read totals, browse sample calls, publish | Replay endpoints | Later |
| P23 | Insights | `/w/:ws/insights` | Tabs Traffic, Latency, Costs, Rules | Change range, group by agent, upstream, model | Insights endpoints | MVP |
| P24 | Audit log | `/w/:ws/audit` | Tamper-evident record of every decision | Filter, open a call, start an export | List audit events, Start export | MVP |
| P25 | Integrity and exports | `/w/:ws/audit/integrity` | Prove the record was not changed; download evidence | Lists of past checks and exports; start a check; download | List and start checks, List and get exports | MVP |
| P26 | Workspace settings | `/w/:ws/settings` | Name, time zone, fail modes, workspace daily budget, retention, danger zone | Save, archive workspace | Get and update workspace, Archive | MVP |
| P27 | Members | `/w/:ws/settings/members` | Who is in the workspace, and pending invites | Invite, change role, remove, cancel invite | Members, List invites, Invite, Cancel invite | MVP |
| P28 | Approver groups | `/w/:ws/settings/approvers` | Who decides which kind of call, and where | Create, edit, delete groups | Approver groups | MVP |
| P29 | Integrations | `/w/:ws/settings/integrations` | Connect Slack | Install, disconnect | Slack integration | MVP |
| P30 | Account | `/account` | Your profile and session | Edit display name, change password (via reset email), sign out | Get current user, Update my profile, Forgot password, Sign out | Later |

### Overlays

Dialogs and drawers open over a page, so they keep the user in context.

| ID | Overlay | Opens from | Type |
| --- | --- | --- | --- |
| O01 | Create agent | P12, P05 | Dialog |
| O02 | Key created, shown once | P13, P05 | Dialog with copy button and warning |
| O03 | Set grant (upstream and tools) | P13 | Drawer |
| O04 | Invite teammate | P27 | Dialog |
| O05 | Decide approval (with note) | P09, P10 | Dialog |
| O06 | Rotate credential | P16 | Dialog |
| O07 | Create or edit approver group | P28 | Drawer |
| O08 | Create or edit alert rule | P11 | Drawer |
| O09 | Rule templates | P20 | Drawer |
| O10 | Start export | P24 | Dialog |
| O11 | Notifications | Top bar | Panel |
| O12 | Workspace switcher | Top bar | Menu |

### System pages and outside surfaces

| ID | Item | Purpose |
| --- | --- | --- |
| E01 | Not found | Wrong link or object in another workspace |
| E02 | No access | Role does not allow the page |
| E03 | Something went wrong | Server error, with `request_id` to copy |
| X01 | Slack approval card | Four states: pending, approved, rejected, expired |
| X02 | Agent-facing message | What the agent reads when blocked or held (text the LLM sees) |
| X03 | Emails | Plain text only. Four templates: invite (join link, inviter, workspace; the names are cut and stripped of line breaks, because users choose them), password reset (link valid 30 minutes), finish creating your account (link valid 60 minutes; asks not to forward it), you already have an account (sign-in link, no token) |

## Main user flows

Seven flows cover every module. Each one is a Figma prototype: the frames named in brackets, linked in order. The first four are the demo flows; design and prototype them first.

### F1 Onboarding: sign-up to first protected call (Admin)

Goal: under 10 minutes, no docs needed.

1. Sign up with email or Google \[P02\] → Create workspace \[P04\] → land on Get started \[P05\]. Email sign-up asks only for the email and shows "Check your email"; the link \[X03\] opens Create your account \[P33\], where the person picks a name and password and is signed in. The account exists only from then on, already verified, so there is no unverified state. Google sign-ups go straight to P04 (changed 9 Dec 2026: email first, replaces the verify page and P34).
2. Step 1, add upstream: pick MCP server or LLM provider, paste URL and credential, **Test connection**. Failure shows `VF_UPSTREAM_UNREACHABLE` inline with a retry.
3. Step 2, label tools: tools sync automatically; Vetoflux suggests labels (from `ScanToolDefinition`); the admin confirms them in one table.
4. Step 3, create agent: name, environment, daily budget → Key created \[O02\], shown once, with copy button.
5. Step 4, connect: code snippet with the gateway URL and key (MCP config and OpenAI SDK tabs). The page waits for the first call and switches to "Connected" when it arrives.
6. Done → Home \[P06\] with a suggestion to start from a rule template \[P20\].

**F1 decisions (19 Nov 2026)**

- Onboarding asks only for what the workspace needs: Create workspace \[P04\] (name, URL slug, time zone), then an optional Invite your team screen (email and role: Admin, Approver or Viewer; uses Invite a teammate, links valid 7 days). Members and policies belong to the workspace, so both fit before any agent exists.
- Everything agent-related happens in Get started \[P05\] inside the app: add upstream (MCP server or model provider), review tool labels, create agent and key, connect your code. Each step is its own frame; the sidebar badge shows steps left.
- Review tool labels is a grid of the five labels per tool, suggested values pre-ticked, `can_receive_pii` never pre-ticked. Tools whose scan found something or whose labels are unsure start held, with the reason on the row.
- Connect your code is code-first: language tabs (Python, TypeScript, cURL) and client choices (MCP client, OpenAI SDK, OpenAI Agents SDK, Anthropic SDK, LangChain / LangGraph, MCP config file), shown as a two-variable `.env` plus a before/after diff. It waits for the first call and switches to Connected.
- Rules are not part of setup. After Connected, the step suggests starting from a rule template \[P20\]; until rules are published every call is allowed and logged.
- Home \[P06\] before the first call shows only workspace-level cards: setup progress, members and invites, upstreams and tools, policy templates. Traffic, approvals, alerts and costs cards appear once calls arrive.

### F2 Approval: a risky call needs a person (Agent, Approver)

1. The agent calls `stripe_refund`; a rule says `require_approval`. The agent waits.
2. Slack card \[X01\] appears in the group's channel: agent, tool, redacted arguments, rule, time left.
3. The approver clicks **Approve** (or opens the call in the dashboard first: Approval detail \[P10\]).
4. The card changes to Approved by …; the agent's call runs and returns its result.
5. Branches: **Reject** → card shows Rejected, agent gets -32006. **No decision in 2 minutes** → agent gets -32002 with a ticket \[X02\]; a later approval lets it retry once within 15 minutes. **No decision before expiry** → card shows Expired.
6. Without Slack, the same decision happens in Approvals \[P09\] → Decide \[O05\]; the badge on the sidebar shows the pending count.

&#91;embedded content: F2 approval outcomes · 4 endings\]

Design the Slack card \[X01\] and Approval detail \[P10\] for all four endings; each needs its own state frame.

### F3 Policy change: edit, prove, publish (Admin)

1. Policy \[P19\] → **Start draft** → Policy editor \[P20\].
2. Add a rule from Rule templates \[O09\] or write CEL; each rule has key, expression, action, approval route.
3. **Validate**: errors show on the rule with line and column (`VF_RULE_INVALID`).
4. **Replay** on the last 7 days → Replay result \[P22\]: newly blocked, newly held, newly allowed, unchanged and not comparable, with sample calls.
5. **Publish** with a change note → back to Policy \[P19\] showing the new active version; the gateway enforces it within about 5 seconds.
6. Later: Policy versions \[P21\] → compare two versions → **Roll back**.

### F4 Investigation: why was this blocked? (Admin, Viewer)

1. Entry points: an alert in Notifications \[O11\], the Home blocked-calls card \[P06\], or a developer pasting a `request_id`.
2. Activity \[P07\] filtered to `outcome = blocked` → Call detail \[P08\].
3. Call detail shows the timeline: received → rules matched (deciding rule highlighted) → verdict → approval events → result scanned (PII placeholders) → cost.
4. From there: open the rule in Policy \[P19\], open the tool \[P18\], or the agent \[P13\].
5. For evidence: Audit log \[P24\] → Start export \[O10\] → Integrity and exports \[P25\] shows the check result and download.

### F5 Tool changed: rug-pull review (Admin)

1. A tool sync finds a changed description; the tool is held. Notification \[O11\] and a badge on Tools.
2. Tools \[P17\], held tools on top → Tool detail \[P18\].
3. Side-by-side diff of the old and new definition, with scan findings (for example "instruction in description", severity High).
4. **Approve** releases the tool; **Reject** keeps it held. Agents calling it meanwhile get -32005.

### F6 Team set-up (Owner)

1. Members \[P27\] → Invite teammate \[O04\] with role → invite email \[X03\] → Accept invite \[P03\].
2. Approver groups \[P28\]: create `finance` route, add approvers, pick Slack channel.
3. Integrations \[P29\]: install Slack (OAuth round trip, back with `slack=connected`).
4. Workspace settings \[P26\]: fail modes for read and write tools, audit retention.

### F7 Forgot password (any user)

1. Sign in \[P01\] → **Forgot password?** → Forgot password \[P31\]: enter email.
2. Always the same confirmation: "If an account exists, a link is on its way" (the API never says whether the email exists).
3. Reset email \[X03\] → Reset password \[P32\]: new password twice, strength hint.
4. Success: "Password changed. You were signed out on other devices." → Sign in \[P01\].
5. Branches: link older than 30 minutes or already used → expired state with **Send a new link**; more than 3 requests in an hour → "Try again in 40 minutes" from `Retry-After`.

## Navigation model

One app shell for every signed-in page: a left sidebar for modules, a top bar for context, and the page body. Auth and onboarding pages (P01–P04, P31–P33) use a plain centred layout with no shell.

### App shell

| Area | Contents | Behaviour |
| --- | --- | --- |
| Top bar, left | Vetoflux logo, workspace switcher \[O12\] | Switcher lists workspaces and **Create workspace** |
| Top bar, middle | Search (Ctrl K) | Jump to any agent, tool, upstream, rule or `request_id` |
| Top bar, right | Notifications bell \[O11\] with unread count, help link, avatar menu (Account, Sign out) | Bell opens a side panel |
| Sidebar | Grouped modules, below | Collapses to icons under 1280 px; active item highlighted; badge counts |
| Page header | Breadcrumb, title, status chip, primary action on the right | One primary button per page |
| Body | Tabs where a page has sub-views, then content | Tabs change the URL (`?tab=keys`) so they can be linked |

### Sidebar groups

| Group | Items | Badge |
| --- | --- | --- |
| (top) | Get started (until setup is done), Home | Steps left |
| Monitor | Activity, Approvals, Alerts | Pending approvals, open alerts |
| Configure | Agents, Upstreams, Tools, Policies | Held tools, draft exists |
| Analyze | Insights, Audit | — |
| (bottom) | Settings (General, Members, Approver groups, Integrations) | — |

### Navigation rules

- **List → detail**: clicking a row opens the detail page; the breadcrumb leads back with filters kept.
- **Cross links**: any agent, tool, rule or upstream name shown anywhere is a link to its detail page. This is what makes F4 fast.
- **Deep links from outside**: Slack card, alert notifications and emails link straight to P10, P08 or P18. An unauthenticated visitor goes to Sign in and returns to the same URL.
- **Workspace in the URL** (`/w/:ws/…`): links are shareable, and switching workspace keeps the current module.
- **Create**: small objects are created in a dialog or drawer without leaving the list (agent, group, alert rule); big set-ups are their own page (Add upstream, Policy editor).
- **Destructive actions** (revoke key, archive, discard draft, roll back) always confirm in a dialog that names the object.
- **Unsaved changes** in the Policy editor and settings forms warn before leaving the page.

## Screen states and permissions

Every page is designed in five states, not just the happy one. Reviewers of a portfolio notice the missing states first.

| State | When | Design rule | Example |
| --- | --- | --- | --- |
| Loading | Data on the way | Skeleton rows in the real layout, no spinners on full pages | Agents table with 5 grey rows |
| Empty | Nothing yet | One line on what this is, one primary button, a link to the docs | "No upstreams yet. Connect an MCP server to start protecting calls." |
| Filled | Normal data | The default frame | 12 agents, 3 held tools |
| Error | Request failed | Inline message from the API `message`, retry button if `retryable`, `request_id` to copy | Readiness down: "Can't load activity. Retry" |
| No permission | Role can't act | Show the page, disable the action, tooltip names the role needed | Viewer sees Publish disabled: "Admins and owners can publish" |

### API errors shown in the UI

| Code | Where it appears | UI treatment |
| --- | --- | --- |
| `VF_VALIDATION_FAILED` | Any form | Message under each field from `details` |
| `VF_VERSION_CONFLICT` | Edit forms, Policy editor | Banner: someone else changed this; **Reload** or **Compare** |
| `VF_RULE_INVALID` | Policy editor | Red marker on the rule, line and column |
| `VF_DRAFT_NOT_VALIDATED` | Publish, Replay | Buttons disabled until Validate passes |
| `VF_UPSTREAM_UNREACHABLE` | Add upstream, Sync | Inline under the URL field, with retry |
| `VF_KEY_LIMIT` | Create key | Dialog: revoke one of the two active keys first |
| `VF_ALREADY_DECIDED` | Approvals | Row updates to the final state, toast names who decided |
| `VF_IN_USE`, `VF_LAST_OWNER` | Archive, delete, role change | Dialog explains what blocks it, links to it |
| `VF_UNAUTHENTICATED`, `VF_TOKEN_EXPIRED` | Anywhere | Silent refresh; if that fails, Sign in and return |
| `VF_INTERNAL`, 5xx | Anywhere | Something went wrong \[E03\] or inline error, with `request_id` |

### Live and time-sensitive data

- **Activity** refreshes every 5 seconds (the API is polled with `after`); a "Paused" toggle stops it while reading.
- **Approvals** show a countdown to the hold deadline; past it, the label becomes "Agent stopped waiting".
- All times show in the workspace time zone, with UTC on hover.

## Brand and theme

Vetoflux should look like a precise instrument, not like an AI product: paper and ink, one signal colour that means "vetoed", hairline rules, dense tables and monospace numbers. The product is a gate and a ledger, so the interface borrows from control panels, lab equipment and printed audit reports.

### What we deliberately avoid

AI-generated product design has a recognisable default. Every item below is banned in Vetoflux files:

- Purple-to-blue or pink-to-orange gradients, gradient text, glowing orbs, mesh or aurora backgrounds.
- Glass cards (blur and transparency), neon accents on navy dark mode.
- Sparkle, brain, robot, magic-wand or shield-with-circuit icons; any icon used as decoration.
- Large soft shadows on every card, pill-shaped everything, 16–24 px corner radius.
- A grid of identical feature cards with an icon, a bold title and two grey lines.
- 3D blobs, isometric stock illustrations, mascots, emoji in headings.
- Hype copy: "Supercharge", "Unleash", "AI-powered", "seamless", "Oops!".
- Inter at one weight everywhere with grey-on-grey text.

### What we do instead

1. **Vermilion means veto.** The brand colour appears only on the logo bar, blocked states and destructive buttons. Primary buttons are ink, not brand colour.
2. **Allowed is quiet.** Normal traffic is neutral ink with a small dot; only exceptions get colour, so a blocked call is found at a glance.
3. **Data is the decoration.** No illustrations. Empty states show a faint schematic of what will appear (rows of a table, the shape of a chart).
4. **Hairlines over shadows.** 1 px rules, 4 px radius on controls, 6 px on panels; shadows only on overlays.
5. **Numbers in mono.** IDs, money, latency, counts and CEL use IBM Plex Mono with tabular figures; text uses IBM Plex Sans. Both are free and open source.
6. **Plain, exact words.** "Blocked: DELETE without WHERE (rule sql-delete-needs-where)" instead of "Something went wrong".

### Palette

| Token | Light | Dark | Use | Contrast on background |
| --- | --- | --- | --- | --- |
| `bg/paper` | `#F3EFE6` | `#16130F` | Page background | — |
| `bg/surface` | `#FBF9F4` | `#1E1A16` | Tables, panels | — |
| `line/rule` | `#DDD6C8` | `#332D27` | Hairline borders and dividers | Decorative only |
| `text/ink` | `#16130F` | `#EDE7DB` | Body text, primary buttons | 16.1 : 1 / 15.0 : 1 |
| `text/quiet` | `#5F574C` | `#A39A8C` | Secondary text, allowed state | 6.2 : 1 / 6.7 : 1 |
| `signal/veto` | `#E0401C` | `#F0603C` | Logo bar, blocked badge fill, danger button | 3.7 : 1 light (fills and large shapes only) |
| `signal/veto-text` | `#B8321A` | `#F0603C` | Blocked text and icons | 5.2 : 1 / 5.7 : 1 |
| `signal/held` | `#8A5A12` | `#E0A84A` | Held, pending, countdowns | 5.2 : 1 / 8.7 : 1 |
| `signal/approved` | `#276B44` | `#5DBB86` | Approved (approvals only) | 5.6 : 1 / 7.9 : 1 |
| `signal/link` | `#2B59C3` | `#7D9BF2` | Links, focus ring | 5.5 : 1 / 6.9 : 1 |

Dark mode is warm near-black ink, not navy. Contrast was computed against `bg/paper` (light) and `#16130F` (dark); body text passes WCAG AA everywhere.

### Type

| Style | Font | Size / line height | Use |
| --- | --- | --- | --- |
| Display | IBM Plex Sans 600 | 28 / 36 | Page titles only |
| Heading | IBM Plex Sans 600 | 18 / 26 | Section headings |
| Body | IBM Plex Sans 400 | 14 / 20 | Default text |
| Small | IBM Plex Sans 400 | 12 / 16 | Help text, table meta |
| Data | IBM Plex Mono 400 | 13 / 20 | IDs, amounts, latency, timestamps |
| Code | IBM Plex Mono 400 | 13 / 20 | CEL, JSON, snippets |
| Label | IBM Plex Mono 500, uppercase, +4% tracking | 11 / 16 | Column headers, status badges |

### Demo logo

The mark is three lines of traffic meeting one vermilion bar. Two short lines pass it; the longest one, the risky call, stops at the bar. The wordmark is lowercase `vetoflux` in IBM Plex Mono 600. It works in one colour, reversed, and down to 16 px, and needs no gradient or shadow. It is a demo mark for the portfolio, not a final identity.

&#91;image: Vetoflux demo logo: light, dark, and the mark at 192, 32 and 16 px\]

Files: `vetoflux-logo.svg` (light), `vetoflux-logo-dark.svg` (dark), `vetoflux-mark.svg` (favicon and app icon).

## Design system

Build the components before the screens, and build every screen only from them. That one rule is what keeps 33 pages consistent.

### Foundations (Figma variables)

| Token group | Decision |
| --- | --- |
| Colour | The palette in Brand and theme, as Figma variables with Light and Dark modes |
| Type | IBM Plex Sans and IBM Plex Mono, the type table above as text styles |
| Spacing | 4 px base, 8 px steps for layout; table rows 36 px, compact 28 px |
| Radius | 4 px controls, 6 px panels and overlays; no pills except count badges |
| Elevation | None on the page; one shadow level for menus, dialogs and drawers |
| Layout | 1440 desktop frame, sidebar 232 px (56 collapsed), 12-column content grid, 24 px gutter, content max 1200 px |
| Icons | One outline set at 1.5 px stroke, 16 and 20 px, used only where they carry meaning (status, actions) |

### Core components

Button (primary, secondary, ghost, danger; sizes S and M), Input, Textarea, Select, Combobox, Checkbox, Radio, Switch, Date range picker, Tabs, Breadcrumb, Sidebar item, Top bar, Avatar, Badge, Tooltip, Toast, Dialog, Drawer, Dropdown menu, Data table (sort, filter bar, pagination, row actions, selection), Stat card, Empty state, Skeleton, Banner, Stepper, Code block with copy.

### Vetoflux components

These carry the product's meaning, so they need the most care.

| Component | Used on | What it shows |
| --- | --- | --- |
| Verdict badge | P07, P08, P09, P24 | Allowed, Blocked, Held, Approved, Rejected, Expired, Log only |
| Tool label chips | P17, P18, O03 | Reads private, Reads untrusted, Sends external, Writes data, Can receive PII |
| PII placeholder token | P08, P10, X01 | `[EMAIL_1]` styled as a chip, tooltip "value hidden by Vetoflux" |
| JSON viewer | P08, P10, P18 | Collapsible arguments and results, placeholders kept |
| CEL rule editor | P20 | Monospace editor, autocomplete for `args.`, `tool.`, `sql.`, inline errors |
| Rule row | P19, P20 | Key, action badge, approval route, enabled switch, matches last 7 days |
| Definition diff | P18 | Side-by-side old and new tool definition, findings with severity |
| Call timeline | P08 | Vertical steps from received to settled, with times |
| Approval countdown | P09, P10, X01 | Time left to the hold deadline and to expiry |
| Money and budget meter | P06, P13, P23 | Dollars from micros; spent of daily budget as a bar |
| Secret reveal field | O02 | Key shown once, copy, warning it won't be shown again |
| Connect snippet | P05 | Tabs for MCP config and OpenAI SDK with the key filled in |
| Chart card | P06, P23 | Title, range, one chart, legend; lines for trends, bars for comparisons |

### Form and interaction patterns

- Labels above fields, help text under, errors replace help text in red.
- Primary action bottom right of forms and dialogs; Cancel to its left.
- Save is explicit (no autosave) except the Policy editor, which autosaves the draft and shows "Saved".
- Toasts for completed actions, banners for page-level problems, dialogs only for decisions.
- Keyboard: Ctrl K search, Esc closes overlays, A and R approve and reject in the Approvals list.

## Figma file setup and build order

Use two Figma files: a **library** file for the design system, published and used by a **product** file for screens and flows. This mirrors how real teams work and keeps components editable in one place.

### Figma pages

| File | Figma page | Contents |
| --- | --- | --- |
| Vetoflux Library | Cover | Name, version, status |
| Vetoflux Library | Foundations | Colour, type, spacing, radius variables in light and dark modes |
| Vetoflux Library | Components | Core components, each with variants and states |
| Vetoflux Library | Vetoflux components | Verdict badge, rule row, diff, timeline and the rest |
| Vetoflux Library | Patterns | Forms, tables with filters, empty states, error banners, dialogs |
| Vetoflux Product | Cover | Project name, links to docs, status per flow |
| Vetoflux Product | Sitemap | The sitemap diagram from this doc, with links to frames |
| Vetoflux Product | User flows | F1–F7 as flow diagrams (FigJam-style connectors) |
| Vetoflux Product | Wireframes | Grey boxes for every page, to agree on layout fast |
| Vetoflux Product | 01 Auth and onboarding | P01–P05, P31–P33, O01, O02 |
| Vetoflux Product | 02 Monitor | P06–P11, O05, O11 |
| Vetoflux Product | 03 Configure | P12–P22, O03, O06, O09 |
| Vetoflux Product | 04 Analyze | P23–P25, O10 |
| Vetoflux Product | 05 Settings | P26–P30, O04, O07, O08, O12 |
| Vetoflux Product | 06 System and outside | E01–E03, X01–X03 |
| Vetoflux Product | Prototype | Linked frames for F1–F4, the demo flows |

### Naming

- Frames: `P13 Agent detail / Keys / Filled`, `P13 Agent detail / Keys / Empty` (ID, page, tab, state).
- Components: `Category/Name` with variant properties, for example `Badge/Verdict` with `verdict=blocked`, `size=sm`.
- Use auto layout everywhere, so frames resize like the real app.

### Build order

| Phase | Work | Output |
| --- | --- | --- |
| 1 Structure | Sitemap and the seven flows in Figma; wireframes for all 33 pages | Agreed layout, no styling |
| 2 Foundations | Variables from Brand and theme, Plex type styles, grid, light and dark modes, logo | Library v0.1 |
| 3 Components | Core components, then Vetoflux components, all with states | Library v0.5 |
| 4 Demo screens | Hi-fi P01–P10, P12, P13, P19, P20, X01 | Screens for F1, F2, F4 |
| 5 Remaining MVP | Upstreams, Tools, Insights, Alerts, Audit, Settings | All 30 MVP pages |
| 6 States | Empty, loading, error, no-permission frames for every MVP page | Complete MVP set |
| 7 Prototype | Link F1–F4; record a short walkthrough for the portfolio | Clickable demo |
| 8 Later pages | P21, P22, P30 | Full set |

Design in phases 1–3 before any hi-fi screen. A screen drawn before its components exist is the main source of inconsistency later.

## Inspiration with Mobbin

Mobbin is connected, but its MCP needs a paid Mobbin plan, so I could not pull screens yet. Once the plan is upgraded, Claude can search it and save the picks into a Mobbin collection named "Vetoflux references". Until then, use this list on mobbin.com (web platform) or on the live products.

The rule for references: borrow **structure and interaction**, never the look. Our look is set by Brand and theme.

| Our page | What to study | Search terms on Mobbin (web) | Products known for it |
| --- | --- | --- | --- |
| P07 Activity, P24 Audit log | Dense log tables, filter bars, live tail, saved filters | "logs table with filters", "audit log" | Stripe, Vercel, Datadog, GitHub |
| P08 Call detail | One event with a timeline, request and response panels | "log detail", "issue detail timeline" | Stripe, Sentry |
| P09, P10 Approvals | Inbox with keyboard triage, approve or reject with context | "inbox triage", "review request" | Linear, GitHub pull request review |
| P05 Get started | Setup checklist that turns green as steps complete; code snippet with key | "onboarding checklist developer", "API quickstart" | Stripe, Clerk, Resend |
| P13 Keys tab, O02 | Create key, show once, copy, revoke | "API keys", "secret key created" | Stripe, OpenAI platform |
| P20 Policy editor | Code editor with validation and a test panel | "rules editor", "code editor with test" | Cloudflare WAF rules, Retool |
| P18 Tool detail | Side-by-side diff with findings | "diff viewer", "version compare" | GitHub |
| P23 Insights | Charts with range picker and group-by | "usage dashboard", "analytics range picker" | Vercel, Datadog, Grafana |
| P26–P29 Settings | Settings with left sub-navigation, danger zone | "settings danger zone", "team members invite" | GitHub, Vercel, Linear |
| P01, P02, P31–P33 Auth | Sign-in with Google, forgot and reset password, expired-link states | "forgot password", "reset password expired link" | Clerk, Linear |

## Alignment with API, database and modules

Every page was checked against the Postman collections, the database design and the module plan on 2026-11-18. Gaps found on either side were fixed; the table shows where each page lands.

| Pages | API (Postman collection) | Database tables | Module |
| --- | --- | --- | --- |
| P01, P02, P31–P33, P30 | S4 · 1 Auth: start and complete sign-up, sign in, Google start and callback, forgot and reset password, me, update profile | `users`, `user_external_logins`, `refresh_tokens`, `user_action_tokens`, `signup_requests`, `email_outbox` | M1 |
| P03, P04, P26, P27 | S4 · 1 Workspaces, Members and invites (incl. List invites) | `workspaces` (incl. `daily_budget_micros`), `memberships`, `invites`, `email_outbox` | M1, M7 |
| Search, O11 | S4 · 1 Search the workspace; Notifications (incl. Mark all read) | trigram indexes on `agents`, `upstreams`, `tools`, `policy_rules`; `notifications` | M12, M10 |
| P05 | Upstreams, Tools, Agents, Keys, Live call feed | progress worked out from existing rows; no extra table | M12 |
| P12, P13, O01–O03 | S4 · 2 Agents, Keys, Grants; Live call feed with `agent_id` | `agents` (incl. `max_calls_per_minute`, `status`), `agent_keys`, `agent_grants` | M1, M7 |
| P14–P16, O06 | S4 · 2 Upstreams | `upstreams`, `upstream_credentials` | M2 |
| P17, P18 | S4 · 2 Tools, Fingerprints | `tools`, `tool_fingerprints` | M3 |
| P19–P21, O09 | S4 · 3 Policies (incl. Test draft on a sample call), Rule templates | `policy_versions`, `policy_rules`, `rule_templates`; S2 `Evaluate` | M4 |
| P22 | S4 · 4 Policy replay | S6 `replay_jobs`, `replay_samples` | M11 |
| P09, P10, P28, P29, O05, O07, X01 | S4 · 3 Approvals, Approver groups, Slack; internal Slack endpoints | S3 `approvals`, `approval_votes`, `approval_events`, `approver_groups`, `approver_group_members`, `slack_installations` | M8 |
| P06, P07, P08, P23 | S4 · 4 Insights, Audit (one call) | ClickHouse `decisions_raw`, `calls_hourly`, `usage_hourly`, `rules_daily`; S5 `audit_events` | M10, M9 |
| P24, P25, O10 | S4 · 4 Audit (incl. List integrity checks, List audit exports) | S5 `audit_events`, `verification_runs`, `export_jobs`, `audit_checkpoints` | M9 |
| P11, O08 | S4 · 4 Alerts (no manual resolve; mute with `is_enabled`) | S6 `alert_rules`, `alerts` | M10 |
| X02 | S1 Gateway JSON-RPC decision codes | — | M5 |

Changes made on 2026-11-18 to align everything:

| Side | Change |
| --- | --- |
| API | 13 new endpoints with Success and Error examples in Postman and the API doc; workspace budget, agent rate limit, live feed filters and alert kinds documented |
| Database | New `user_action_tokens` and `email_outbox` tables; `workspaces.daily_budget_micros`; `agents.max_calls_per_minute`; search indexes; S4 DBML file updated (22 tables) |
| UI | Pages P31–P33; Google buttons; Test panel in the editor; pause and limits on agents; invites list; alert muting instead of resolve; flow F7 |

## Decisions

| Question | Decision (2026-11-18) |
| --- | --- |
| Can admins manage members? | Yes: invite, change roles, remove, cancel invites |
| Can viewers export? | Yes: start exports and integrity checks |
| Forgot password? | Yes: pages P31 and P32, flow F7, two new endpoints, `user_action_tokens` table |
| Mobile? | Desktop-first, 1440 px; Approvals may get a narrow layout later |
| Brand? | Demo logo and theme in Brand and theme below |
| Google sign-in and email verification | Added, because the database already had `user_external_logins` and `email_verified_at` |
| MFA | Later: `has_mfa` exists, but no pages or endpoints yet |
| Marketing and docs sites | Out of scope |
| Invite link form (9 Dec 2026) | `/invite#token=…`: the token is in the fragment, so it never reaches the server, CDN logs or `Referer`. P03 reads it, removes it with `history.replaceState`, sends `Referrer-Policy: no-referrer` and loads no third-party scripts (spec s4-workspaces Q7) |
| Invitee without an account (9 Dec 2026) | P03 sends them through the normal sign-up (email first or Google), then back to the invite; they must sign in with the invited email. No separate accept-and-create path (Q5, Q6) |
| Emails (9 Dec 2026) | Plain text only, sender from config (`EMAIL_FROM`) (Q21) |

## Sync review decisions (19 Nov 2026)

Designs, API, database and module plan were checked against each other module by module. Decisions that changed something:

### M1 Identity and access

- Sign-in and sign-up offer email and password plus Google only. “Continue with SSO” is removed: SSO/SAML is a later, enterprise feature with no endpoints yet.
- No “Keep me signed in” option: every session uses the rotating refresh cookie.
- The landing \[1.1\] and pricing \[1.2\] pages stay in the design and now say only what the product does: code-first setup (gateway URL and agent key), the real sample data, PII kinds from M6 (email, phone, card, PAN, Aadhaar), and the stdio wrapper as a working option. Proposed pricing, for engineering teams moving agents to production: Starter free (100k checked calls a month, 3 agents, approvals in the app and Slack, 30-day audit history, 7-day replay); Team $99 per workspace a month (2M checked calls, then $0.04 per 1,000; unlimited agents, approver groups and members; model budgets; 1-year audit history and exports; 30-day replay); Enterprise custom (self-hosted gateway on request, custom retention, SSO on the roadmap). Slack approvals and the signed audit log are in every plan, because they are what customers judge Vetoflux on. Plan limits are not enforced by any service yet; metering needs its own design before launch.
- Accept invite \[P03\] now has its own frame (1.11): invited email fixed, Google or password, then the workspace.
- Invites give admin, approver or viewer. Owner is only given by changing a member’s role, so a stray invite link can never hand over a workspace.
- Passwords need at least 12 characters (API Sign up).
- Workspace settings can change name and time zone as well as the other settings; the URL slug never changes.
- Sample data uses one workspace history: Acme Pay was set up on 1 Nov 2026.

### M2 Upstreams and secrets

- Test connection is a real endpoint now (POST /upstreams/test): it checks reach, sign-in and tools without saving, so a wrong token is caught before anything is stored. Onboarding step 1 and Add upstream both use it.
- Upstreams show the last 4 characters of the current credential (new column credential\_hint), so an admin can tell which token is live without the secret leaving the vault.
- Get upstream returns the agents that have a grant, which the Settings tab and the archive check need.
- The local stdio wrapper moved into v1 on 24 Nov 2026 (module plan), so it is a working option on Add upstream, onboarding and the landing page, no longer marked “Coming next”. The LLM proxy, PII placeholders, model budgets, signed checkpoints and alert rules moved into v1 with it, so Alerts \[P11\] is now an MVP page. Audit export moved into v1 the same day, so Integrity and exports \[P25\] is MVP too.

### M3 Tool registry

- Admins can turn a tool off for every agent (PATCH tool with status disabled), for example a dangerous tool you never want called while you work out a rule. It leaves tools/list and calls get the new code -32008 VF\_TOOL\_DISABLED. This fills the gap between the database (which had disabled) and the API (which had no way to set it). Tool detail \[P18\] shows “Turn off for every agent”.
- Every new tool starts held until its first review, not only the ones the scan flags: a tool that appears after setup is as risky as a changed one. In onboarding the admin confirms most of them in one go (Review tool labels); the scan and unsure labels decide which ones keep a reason and stay held.
- After a rejected change the tool stays held; it becomes active again by itself if the server goes back to the approved definition.

### M4 Policy

- Rule conditions have a documented list of fields (API doc, Policies): agent, call kind, tool and its labels, arguments, session flags, PII found, model and estimated cost, and the SQL helpers. The rules already in the design use only these fields.
- Validate warns when an approval route has no group (the default group will decide) instead of failing, so a typo is visible but never blocks an urgent fix.
- Replay results always show five buckets: newly blocked, newly held, newly allowed, unchanged and not comparable. Newly allowed matters as much as newly blocked: it is how a team sees that loosening a rule is safe.
- Holding new and changed tools moved from P1 to MVP in the module plan, matching F5 and the Tools pages.

### M5 Traffic proxy and M6 Inspection

- After a person approves a call the agent stopped waiting for, it has 15 minutes to retry with the approval ID (the API rule). Approvals pages said “until the approval expires”; they now say 15 minutes. A short window stops an old approval from being replayed hours later.
- In Activity, a held call whose 2-minute hold ran out shows “Timed out” (PENDING\_TIMEOUT), not “Expired”, which is reserved for approvals nobody decided within their group’s expiry.
- X02 (agent-facing messages) is designed: the JSON-RPC errors for blocked and held calls, the OpenAI-style error for model calls, and the full list of decision codes with what the agent should do. error.message is written for the model so it can explain the refusal to the user.
- -32005 VF\_TOOL\_HELD now reads “new or changed tool, awaiting review”, matching M3.

### M7 Spend and loop control

- Daily budgets and daily call limits reset at midnight in the workspace time zone, not at 00:00 UTC. A team in India would otherwise get its budget back at 05:30 in the middle of its night, and reports would not match the bill they see. API timestamps stay in UTC; the S1 Redis day key uses the local date. Budget and limit errors carry error.data.resets\_at.
- Agent pages, the Settings time zone field and the gateway error table say “midnight, workspace time zone”.
- Every alert kind now has a defined threshold meaning; loop\_spike counts calls the loop breaker stopped, so the Alerts sample no longer shows more repeats than the loop breaker allows.

### Gaps closed (20 Nov 2026)

- System pages E01 Not found, E02 No access (shown as the viewer Meera) and E03 Something went wrong (with a request ID to copy).
- 3.0 Get started with the unverified-email banner from F1: setup continues, key creation waits for the confirmation. (Superseded 8 Dec 2026, then 9 Dec 2026: no banner and no unverified state; every account is verified from the moment it exists.)
- Expired-link states for P32 (1.12), P33 (1.13) and P03 (1.14).
- 11.2b Policy editor with a validate warning (a route with no group, and a one-click fix).
- Page 16 · Prototype A–Z: flows F1–F7 as clickable copies of the real frames, one row per flow, each with its own starting point. Figma cannot link across pages, so this page is the end-to-end demo; the module pages keep their own local prototypes.

### M8 Approvals

- Approve-later-then-retry (15 minutes after the decision) is in v1, not P1: most Slack approvals take longer than the 2-minute hold, so without it held calls would mostly fail.
- The Approval Service reads roles from the gateway config, so a role change applies in about 5 seconds and a Slack click is checked inside Slack’s 3-second limit.
- Approvals stay open 24 hours by default (5 minutes to 7 days per group).
- No bar on self-approval in v1, because Vetoflux does not know which end user triggered a call; a later optional x-vetoflux-user header can add it.
- The Approvals tabs show counts for the last 7 days, matching Insights (142 approved, 9 rejected, 3 expired, 1 cancelled, 4 pending), and the note explains the “Agent stopped waiting” label.

### M9 Audit

- Audit retention is a choice of fixed classes (30 days, 1 year, 3 years, 7 years), limited by plan: Starter 30 days, Team 1 year, Enterprise any. Settings shows only the classes the plan allows; a change applies to new events.
- The audit log filters by time, agent, tool, outcome and event kind, and the API now lists those filters.
- If recording ever pauses (a halted chain), agents keep running, owners and admins get an alert, and the Audit page shows a “Recording paused” banner; nothing is lost, because the events wait and are recorded on replay.
- Every export carries the signed daily checkpoints for its range, the public key and the standalone checker, so a customer or their auditor can verify it without trusting Vetoflux. Sending checkpoints to the customer’s own bucket comes later.
- Checkpoints stay daily in v1; hourly checkpoints are a later Enterprise option.

### M10 Insights and alerts

- Alerts now reach people where they work: every alert shows on the Alerts page and in notifications, and each rule can also post to a Slack channel (the Slack app already installed for approvals) and email owners and admins. The New alert rule drawer \[7.3\] has both fields; the cooldown limits every channel.
- Insights gains a Privacy tab \[12.5\] built on the existing detections rollup: how much personal data of each kind (email, phone, PAN, card, Aadhaar) was replaced with placeholders, per agent and tool. It shows counts only, never values, and answers the DPDP question Indian customers ask first: what personal data reaches model providers and tools. New endpoint: Personal data found.
- The sample numbers across Traffic, Latency, Costs, Rules and Privacy were checked and agree (84,620 calls, 412 blocked, 159 held, $374.48 month to date; 3,410 calls with personal data match the mask-pii rule).
- Fixed in the design: the budget alert rule said Warning in the drawer but Info in the list; it is Info.
- S6 open questions decided: the Python ingester stays, ClickHouse Cloud for v1, 13 months of rollups, no extra projection until the load test asks for one.

### M11 Replay

- Replay now covers model calls as well as tool calls, so cost and model rules (like hold-expensive-model-calls) can be tested before publishing. Prompts are never stored, so a rule on prompt text counts as not comparable.
- New Start replay dialog \[11.10\] behind the editor's Replay button: range (default last 7 days; Starter up to 7 days, Team 30), agents, tools, and tool or model calls. It states that nothing is forwarded and no approvals are sent.
- Replay result \[11.4, 11.5\] reads “tool and model calls”: 89,004 replayed (81,904 tool, 7,100 model), 6 newly blocked, 88,692 unchanged, 306 not comparable, and says results are an estimate.
- One replay at a time per draft; editing the draft cancels a running replay, and Publish warns when the latest replay is older than the draft.

### M12 Dashboard

- Search had an API (Search the workspace) and a top-bar field but no screen. New frame 4.3 Search shows results grouped as tools, policy rules and calls; pasting a request ID opens that call, which is the developer entry point of the investigation flow. The shortcut is Ctrl K on Windows and Linux and ⌘K on Mac (the mocks are drawn on a Mac).
- Home \[4.2\] now matches the approval decisions from M8: the card reads “Approve while the agent waits, or later: it can retry for 15 minutes after approval”, the column is “Agent waits”, and the KPI says when the oldest agent stops waiting instead of calling it an expiry.
- Home's recent blocked calls no longer show a budget block for support-bot, which is at 82% of its budget; that row is now fetch\_url held by its changed definition (VF\_TOOL\_HELD), matching the Tools and Alerts samples.
- Onboarding (2.x), Get started (3.0–3.4), Settings (14.x), the workspace switcher, notifications and the system pages were checked in M1–M10 and need no change here.
- Page 16 Prototype A–Z refreshed on 20 Nov 2026: the ten copies of changed screens (Home, Approvals, Replay result, Publish, four Audit screens, Notifications) were re-taken from the current frames with their links, F3 now goes Draft → Start replay \[11.10\] → Replay result → Publish, and the page has one starting point per flow (F1–F7); all 57 links were checked.
