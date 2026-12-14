# Spec · dashboard-foundation-auth

Status: DRAFT — awaiting approval · Proposed branch: `feat/dashboard-foundation-auth` (from `main`) · Planned: 9 Dec 2026
Source: `docs/plan/uiux.md`, `docs/plan/api.md`, `docs/plan/timeline.md` (Week 1, Days 6–7), and completed backend specs `docs/specs/s4-foundation.md` (PR #7) and `docs/specs/s4-sign-in.md` (PR #9).
**Depends on:** completed S4 endpoints on `main` (`s4-foundation` and `s4-sign-in`).

**Goal:** establish the dashboard's engineering workflow (conventions, dedicated task tracker, Antigravity skills, and specialized review/test subagents), bootstrap the modular React + Vite SPA (`apps/dashboard`) with the Vetoflux design-system foundations and reusable UI primitives, and deliver the full auth slice that matches S4's completed backend (`P01 Sign in`, `P02 Sign up`, `P33 Create your account`, Google OAuth round-trip, rotating refresh-cookie session lifecycle, `E01 Not found`, `E03 Something went wrong`).

**Out of scope:** workspaces, members, invites, and `GET /me` (`P03`, `P04`, `P27`, `O04`, `O12` — `s4-workspaces` is still in progress on the backend; these will be the next spec `dashboard-workspaces`); forgot/reset password (`P31`, `P32` — not yet built in S4); agents, upstreams, tools, policies, approvals, activity, insights, audit, and settings pages; any changes to backend services or `packages/*`.

---

## 1. Human-review zones (read first)

Per `CLAUDE.md` and `.github/CODEOWNERS`, these paths require your explicit review before merge:

| Path | Why it is a zone | Steps |
|---|---|---|
| `apps/dashboard/package.json`, `pnpm-lock.yaml` | CODEOWNERS: dependencies and scripts | 4 |
| `pnpm-workspace.yaml` | CODEOWNERS: only if any new dev dependency needs an `allowBuilds` entry | 4 (if needed) |
| `.dependency-cruiser.cjs` | CODEOWNERS: adds `apps/dashboard` layer rules and excludes `*.test.tsx` unit tests | 5 |
| `eslint.config.js` | CODEOWNERS: enables React JSX/DOM rules for `apps/dashboard` (if Q6 = A) | 5 |

**Not touched (deliberately isolated from backend work):** `.claude/`, `docs/tasks/CURRENT.md`, `apps/control-plane/`, and every other backend app or package. Dashboard workflow files live in `.agents/` and `docs/tasks/DASHBOARD_CURRENT.md`.

---

## 2. Contracts touched

### 2.1 Completed S4 HTTP endpoints (from `docs/specs/s4-sign-in.md` & `s4-foundation.md`)

All paths are under `${VITE_API_BASE_URL}/api/v1` (except `/healthz`, `/readyz`).

| Endpoint | Method & path | Request | Success | Errors handled in UI |
|---|---|---|---|---|
| Start sign-up | `POST /auth/signup/start` | `{ email }` | `202` empty body | `400 VF_VALIDATION_FAILED`, `429 VF_RATE_LIMITED` (`Retry-After`) |
| Complete sign-up | `POST /auth/signup/complete` | `{ token, password, display_name }` (`credentials: "include"`) | `201` `SessionResponse` + `__Secure-vf_rt` cookie | `400 VF_VALIDATION_FAILED`, `400 VF_TOKEN_INVALID`, `409 VF_CONFLICT` |
| Sign in | `POST /auth/login` | `{ email, password }` (`credentials: "include"`) | `200` `SessionResponse` + `__Secure-vf_rt` cookie | `400 VF_VALIDATION_FAILED`, `401 VF_INVALID_CREDENTIALS`, `423 VF_ACCOUNT_LOCKED` (`Retry-After`), `429 VF_RATE_LIMITED` |
| Start Google sign-in | `GET /auth/google/start?return_to=…` | Full-page browser navigation | `302` to Google | `400 VF_VALIDATION_FAILED` (bad `return_to`) |
| Google callback | `GET /auth/google/callback` | Browser redirect from Google → S4 → Dashboard | `302` to `{DASHBOARD_ORIGIN}{return_to}` with refresh cookie | `302` to `/login?error=<VF_CODE>` where `<VF_CODE>` ∈ `{VF_OAUTH_STATE_INVALID, VF_OAUTH_EMAIL_UNVERIFIED, VF_DEPENDENCY_UNAVAILABLE, VF_UNAUTHENTICATED}` |
| Refresh session | `POST /auth/refresh` | No body, `credentials: "include"` | `200` `SessionResponse` + rotated cookie | `401 VF_UNAUTHENTICATED`, `401 VF_REFRESH_REUSED` (entire session family revoked) |
| Sign out | `POST /auth/logout` | No body, `credentials: "include"` | `204` cookie cleared | `401 VF_UNAUTHENTICATED`, `401 VF_REFRESH_REUSED` |

Exact wire shapes from `apps/control-plane/src/modules/identity/interface/http/schemas/`:
- `UserResponse`: `{ id: string /* usr_<32 hex> */, email: string, display_name: string, email_verified_at: string /* ISO 8601 UTC */ }`
- `SessionResponse`: `{ user: UserResponse, access_token: string, token_type: "Bearer", expires_in: number }`
- `VetofluxErrorJSON` (from `@vetoflux/errors`): `{ code: ErrorCode, message: string, rule_id: string | null, request_id: string, retryable: boolean, details?: { field: string; rule: string }[] }`
- S4 CORS & parser constraints (`apps/control-plane/src/app.factory.ts`):
  - `origin: [config.DASHBOARD_ORIGIN]`, `credentials: true`
  - `allowedHeaders: ["authorization", "content-type", "idempotency-key"]`
  - `exposedHeaders: ["x-request-id", "retry-after"]`
  - Fastify removed `text/plain` body parsing: POST requests with a body MUST send `Content-Type: application/json`; POST requests without a body (`/auth/refresh`, `/auth/logout`) MUST send no body and no `Content-Type` header.
  - `/auth/refresh` and `/auth/logout` strictly check `Origin === DASHBOARD_ORIGIN`.

### 2.2 Dashboard routes in this slice (`docs/plan/uiux.md`)

| ID | Page | Route | Notes |
|---|---|---|---|
| P01 | Sign in | `/login` | Email + password, Continue with Google, reads `?error=` from Google callback, safe `?return_to=` |
| P02 | Sign up | `/signup` | Email-only form + Continue with Google → neutral "Check your email" confirmation state |
| P33 | Create your account | `/signup/complete#token=…` | Reads `#token=` once into memory, strips fragment via `history.replaceState`, `Referrer-Policy: no-referrer`; opening mutates nothing; name + 12+ char password; handles expired/used (`VF_TOKEN_INVALID`) and existing account (`409 VF_CONFLICT`) |
| — | Authenticated landing (temporary seam) | `/` | Protected route showing signed-in user identity (`display_name`, `email`), active session status, and **Sign out** (`POST /auth/logout`); replaced cleanly by workspace resolution (`/new` / `/w/:ws`) in the next spec once `s4-workspaces` merges |
| E01 | Not found | `*` | Unknown route with link back to `/` or `/login` |
| E03 | Something went wrong | Error boundary | Uncaught render failure or unrecoverable 5xx with copyable `request_id` when available |

---

## 3. Architecture, modularity & design-system conventions

Everything in `apps/dashboard` follows `docs/architecture/service-layouts.md` ("Dashboard") expanded into a dedicated `docs/architecture/dashboard-conventions.md`.

### 3.1 Modular folder layout

```
apps/dashboard/
  index.html                           # <meta name="referrer" content="no-referrer">, IBM Plex fonts, no 3rd-party scripts
  vite.config.ts                       # Vite + React plugin + dev headers (Referrer-Policy: no-referrer)
  vitest.config.ts                     # Unit (src/**/*.test.ts(x)) & integration (test/integration/**/*.int.test.tsx) projects
  tsconfig.json                        # Extends tsconfig.base.json; DOM lib, react-jsx, erasableSyntaxOnly, includes src + test
  public/
    favicon.svg                        # Vetoflux mark (3 lines + vermilion bar)
  src/
    main.tsx                           # Composition root only: reads VITE_* env via typed config, mounts <App />
    app/
      app.tsx                          # Composes providers + router + root ErrorBoundary
      providers.tsx                    # QueryClientProvider, ThemeProvider, AuthProvider
      router.tsx                       # Route table + RequireAuth / RequireGuest wrappers
      config.ts                        # Validates VITE_API_BASE_URL at startup (fails loud if invalid)
    shared/
      styles/
        tokens.css                     # Light & dark CSS variables matching docs/plan/uiux.md palette, type, spacing, radii
        reset.css                      # Minimal base reset, tabular-nums for mono, focus-visible ring (signal/link)
      api-client/
        http-client.ts                 # Thin typed fetch wrapper (credentials, JSON parsing, timeout, x-request-id, Retry-After)
        api-error.ts                   # VetofluxApiError wrapping @vetoflux/errors codes + details + retryAfterSeconds
        http-client.port.ts            # Transport interface so tests inject in-memory fakes without mocking globals
        index.ts
      lib/
        return-path.ts                 # Validates safe internal return_to paths (blocks //evil.com, http://, javascript:)
        fragment-token.ts              # Extracts #token= once and scrubs window.location.hash via history.replaceState
        format-retry-after.ts          # Formats Retry-After seconds into plain human text ("Try again in 14 minutes")
      ui/                              # Pure, domain-free design-system primitives (one component per folder/file)
        brand/
          vetoflux-logo.tsx            # Inline SVG wordmark + mark (light/dark via currentColor + signal/veto token)
        button/
          button.tsx                   # Variants: primary (ink), secondary, ghost, danger (vermilion); sizes sm/md; loading state
        input/
          input.tsx                    # Text/email input with 4px radius, 1px hairline rule, error state, aria-invalid
          password-input.tsx           # Input with show/hide toggle and accessible label
        form-field/
          form-field.tsx               # Label above, control slot, help text below replaced by error text in veto-text
        banner/
          banner.tsx                   # Tone: info, warning (held), error (veto), success (approved); optional request_id copy
        divider/
          divider.tsx                  # Horizontal hairline divider with optional centered label ("or")
        card/
          panel.tsx                    # 6px radius bg/surface container with 1px line/rule border (no heavy shadow)
        skeleton/
          skeleton.tsx                 # Loading skeleton bar for loading states (no full-page spinners)
        copy-button/
          copy-button.tsx              # Copies text (e.g., request_id) with accessible "Copied" feedback
        auth-layout/
          auth-layout.tsx              # Plain centred auth shell (no sidebar/topbar) per uiux.md Navigation model
        error-boundary/
          error-boundary.tsx           # React ErrorBoundary rendering E03 Something went wrong
        system-page/
          system-page.tsx              # Shared layout for E01 Not found, E02 No access, E03 Something went wrong
        theme/
          theme-provider.tsx           # Light / Dark mode context (data-theme="light|dark", system preference default)
          theme-toggle.tsx             # Minimal icon toggle (no hype copy)
        index.ts                       # Barrel export for shared/ui primitives only
    features/
      auth/                            # Bounded UI feature for identity & sessions
        api/
          auth.types.ts                # Wire request/response TypeScript types matching S4 exactly
          auth.api.ts                  # Typed calls to S4 /auth/* through HttpClient (replaces services/auth.service.ts)
        validators/
          sign-in.schema.ts            # Zod schema for P01 (types inferred via z.infer)
          sign-up.schema.ts            # Zod schema for P02 (email only)
          complete-sign-up.schema.ts   # Zod schema for P33 (display_name 1–100, password 12–128)
        model/
          auth.store.ts                # Memory-only Zustand store (NO persist!) + single-flight refresh mutex
          auth-error-messages.ts       # Maps VF_* error codes + details to plain uiux.md copy (never hype copy)
        hooks/
          use-auth.ts                  # Selector/context hook for current session & status
          use-sign-in.ts               # TanStack Query mutation for POST /auth/login (no router/toast side effects)
          use-start-sign-up.ts         # TanStack Query mutation for POST /auth/signup/start
          use-complete-sign-up.ts      # TanStack Query mutation for POST /auth/signup/complete
          use-sign-out.ts              # TanStack Query mutation for POST /auth/logout + queryClient.clear()
        context/
          auth-provider.tsx            # Boots session via silent refresh, wires 401 refresh interceptor, exposes session state
        components/
          google-sign-in-button.tsx    # Full-page navigation to GET /api/v1/auth/google/start?return_to=… (no 3rd-party SDK)
          sign-in-form.tsx             # React Hook Form + zodResolver for P01 (inline field errors, lockout/OAuth banners)
          sign-up-form.tsx             # Email-only React Hook Form for P02
          check-email-state.tsx        # Neutral post-submit state for P02
          complete-sign-up-form.tsx    # Display name + password React Hook Form for P33
          invalid-token-state.tsx      # Expired/used link state for P33 ("Request a new link")
          existing-account-state.tsx   # 409 conflict state for P33 ("Sign in")
          require-auth.tsx             # Route guard: loading skeleton while booting, redirects to /login?return_to=…
          require-guest.tsx            # Route guard: redirects signed-in users away from /login and /signup
        pages/
          sign-in-page.tsx             # P01 composition (< 80 lines)
          sign-up-page.tsx             # P02 composition (< 80 lines)
          complete-sign-up-page.tsx    # P33 composition (< 100 lines)
          signed-in-home-page.tsx      # Temporary authenticated landing until dashboard-workspaces
        index.ts                       # Public API of features/auth (only file app/ or other features may import)
  test/
    setup.ts                           # @testing-library/jest-dom matchers, cleanup
    fakes/
      fake-http-client.ts              # Hand-written in-memory HttpClient implementing HttpClientPort (scripted responses + call log)
    builders/
      session.builder.ts               # aUser(), aSession(), anApiError() builders
    integration/
      auth-flows.int.test.tsx          # Full router + AuthProvider + FakeHttpClient end-to-end UI flow tests
```

### 3.2 Modularity & dependency rules (enforced by `.dependency-cruiser.cjs` and review subagents)

1. **Inward feature boundaries:**
   - `shared/` NEVER imports `features/` or `app/`.
   - `shared/ui/` NEVER imports `shared/api-client/` or `features/` (primitives stay 100% pure and reusable across all 33 screens).
   - `features/<A>/` NEVER imports internals of `features/<B>/`; cross-feature imports go only through `features/<B>/index.ts`.
   - `components/` and `pages/` NEVER call `fetch` directly; they use feature `hooks/` → feature `api/` → `shared/api-client/`.
   - `src/` NEVER imports `test/`. No circular dependencies anywhere.
2. **Anti-bloat file discipline:**
   - One primary export (component, hook, or pure module) per file; kebab-case filenames matching the rest of the monorepo.
   - Soft ceiling of **~150 lines per component file** (pages should be thin orchestrators under ~100 lines that compose smaller focused components). If a component accumulates multiple visual states or form sections, split each state/section into its own file (e.g., `sign-up-form.tsx` + `check-email-state.tsx`).
   - No catch-all `utils/`, `helpers/`, or `common/` directories — put small pure functions beside their single caller or in a named topic file under `shared/lib/`.
3. **Design & brand fidelity (`docs/plan/uiux.md` + Figma MCP):**
   - Before implementing `shared/ui/` primitives (Step 6) and auth pages (Steps 10–12), fetch the exact variables, component specs, and frame screenshots from the connected Figma **Vetoflux Library** and **Vetoflux Product** files using the `figma-design-to-code` skill.
   - Where Figma frames predate the Dec 9 backend changes (e.g., email-first sign-up replacing password-at-signup + verify page), the **completed S4 backend contract and updated `uiux.md` win on flow**, while Figma sets the visual hierarchy, spacing, typography, and component craft.
   - Strictly enforce `uiux.md` "What we deliberately avoid": zero gradients, zero glass cards, zero neon/glow, zero decorative icons, zero hype copy.

---

## 4. Dashboard workflow tooling: conventions, task tracker, skills & subagents

Because the backend is actively developed in another client using `.claude/` and `docs/tasks/CURRENT.md`, the dashboard gets its own parallel, non-conflicting setup under `docs/` and `.agents/` (Antigravity's native workspace discovery root):

| Path | Purpose |
|---|---|
| `docs/architecture/dashboard-conventions.md` | Authoritative frontend conventions doc (layers, modularity ceiling, pure UI vs feature components, styling tokens, TanStack Query rules, testing placement & fakes, security checklist). |
| `docs/tasks/DASHBOARD_CURRENT.md` | Dedicated dashboard step checklist mirroring `docs/tasks/CURRENT.md` (spec link, branch, `[HRZ]`/`[DEP]` tags, session notes). |
| `.agents/rules/dashboard.md` | Always-on workspace rule for Antigravity when working in `apps/dashboard`: strict scope, modularity, security rules, testing conventions, comment rules. |
| `.agents/skills/dashboard-plan/SKILL.md` | Procedure for planning the next dashboard slice from completed backend specs + Figma frames into `docs/specs/dashboard-<slug>.md` and stopping for approval. |
| `.agents/skills/dashboard-implement/SKILL.md` | Test-first step-by-step execution loop: pick next unchecked step in `DASHBOARD_CURRENT.md` → `dashboard-test-author` writes failing tests → minimal clean implementation → `typecheck`, `lint`, `test`, `depcruise` → tick step & commit one step at a time. |
| `.agents/skills/dashboard-component/SKILL.md` | Blueprint for adding a reusable primitive to `shared/ui/` or feature component: Figma inspection, 5 states, light/dark tokens, keyboard/ARIA accessibility, size budget, colocated `.test.tsx`. |
| `.agents/skills/dashboard-review/SKILL.md` | Runs the three review subagents in parallel in fresh read-only contexts, merges findings ordered by severity, and lists touched Human-Review Zones before PR. |
| `.agents/agents/dashboard-code-reviewer.md` | Subagent prompt: reviews diff against spec & Figma for React best practices (no effect abuse, stale closures, race conditions), clean code, accessibility (ARIA, labels, focus), and test quality. |
| `.agents/agents/dashboard-security-reviewer.md` | Subagent prompt: adversarial SPA security review (XSS, token storage, single-flight refresh race, fragment token scrubbing, `no-referrer`, open redirects, CSRF/Origin, PII/secret leakage, supply chain). |
| `.agents/agents/dashboard-architecture-reviewer.md` | Subagent prompt: enforces modular boundaries (`shared/ui` purity, feature isolation, zero `fetch` in components, file-size anti-bloat, TanStack Query key hygiene, `pnpm depcruise` pass). |
| `.agents/agents/dashboard-test-author.md` | Subagent prompt: writes failing tests first from the spec's test list using Vitest + React Testing Library + `test/fakes/` (never touches production code; unhappy paths first). |

During execution, each subagent in `.agents/agents/` is registered via `define_subagent` and invoked via `invoke_subagent` so reviews run in clean, independent contexts.

---

## 5. Step list (one commit per step)

Workflow & conventions (no app code yet):
1. `docs: add dashboard architecture conventions` (`docs/architecture/dashboard-conventions.md`)
2. `agents: add dashboard rules, skills and subagent specs` (`.agents/rules/dashboard.md`, `.agents/skills/dashboard-*/SKILL.md`, `.agents/agents/dashboard-*.md`)
3. `docs: initialize dashboard task tracker` (`docs/tasks/DASHBOARD_CURRENT.md` from this approved spec)

Dashboard tooling & build foundation:
4. `dashboard: add React, Vite, TanStack Query, React Router and Vitest dependencies` **[DEP][HRZ: apps/dashboard/package.json, pnpm-lock.yaml]** (plus `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `public/favicon.svg`, `src/app/config.ts`)
5. `dashboard: add depcruise layer rules and ESLint React config` **[HRZ: .dependency-cruiser.cjs, eslint.config.js]**

Design system foundations & reusable primitives (after Figma Library inspection):
6. `dashboard: add design tokens (light/dark), typography and base styles` (`src/shared/styles/tokens.css`, `reset.css`, `src/shared/ui/theme/*`, `src/shared/ui/brand/vetoflux-logo.tsx`)
7. `dashboard: add core form and feedback UI primitives with unit tests` (`Button`, `Input`, `PasswordInput`, `FormField`, `Banner`, `Divider`, `Panel`, `Skeleton`, `CopyButton`, `AuthLayout`, `SystemPage`, `ErrorBoundary`)

API client & error handling (test-first):
8. `dashboard: add typed HttpClient, VetofluxApiError and lib helpers with tests` (`src/shared/api-client/*`, `src/shared/lib/{return-path,fragment-token,format-retry-after}.ts`, `test/fakes/fake-http-client.ts`, `test/builders/session.builder.ts`)

Auth domain, session lifecycle & guards (test-first):
9. `dashboard: add auth API adapter, in-memory session store and single-flight refresh mutex with tests` (`src/features/auth/api/*`, `src/features/auth/model/*`, `src/features/auth/context/auth-provider.tsx`, `src/features/auth/hooks/*`)
10. `dashboard: add router, app shell providers, route guards and E01/E03 pages with tests` (`src/app/{app,providers,router}.tsx`, `src/main.tsx`, `RequireAuth`, `RequireGuest`, `SignedInHomePage`)

Completed-backend auth screens (after Figma Product frame inspection, test-first):
11. `dashboard: implement P01 Sign in page with Google OAuth and error handling` (`sign-in-form.tsx`, `google-sign-in-button.tsx`, `sign-in-page.tsx` + tests)
12. `dashboard: implement P02 Sign up page (email-first) and Check your email state` (`sign-up-form.tsx`, `check-email-state.tsx`, `sign-up-page.tsx` + tests)
13. `dashboard: implement P33 Create your account page with fragment token scrubbing` (`complete-sign-up-form.tsx`, `invalid-token-state.tsx`, `existing-account-state.tsx`, `complete-sign-up-page.tsx` + tests)

End-to-end UI flow tests & multi-agent review:
14. `dashboard: add auth integration flow tests` (`test/integration/auth-flows.int.test.tsx`)
15. Run `dashboard-review` (`dashboard-code-reviewer`, `dashboard-security-reviewer`, `dashboard-architecture-reviewer` in parallel), resolve findings, run full verification (`typecheck`, `lint`, `test`, `build`, `depcruise`, `gitleaks`).

---

## 6. Threat notes & security defences

| Threat | Concrete scenario | Defence in `apps/dashboard` |
|---|---|---|
| Token theft via XSS persistence | Storing `access_token` in `localStorage` or `sessionStorage` lets any injected script or extension exfiltrate it permanently | `access_token` lives strictly in module/Zustand memory inside `auth.store.ts` (never `persist`); page reload silently re-acquires via the `HttpOnly` `__Secure-vf_rt` cookie (`POST /auth/refresh`). |
| False session revocation (`VF_REFRESH_REUSED`) | Two concurrent API calls both receive `401 VF_TOKEN_EXPIRED` and fire two `POST /auth/refresh` requests with the same cookie; S4 treats the second as token theft and revokes the entire session family | Single-flight refresh mutex (`auth.store.ts`): while one refresh promise is in flight, all callers await the same promise; if a refresh already succeeded for the current token generation, retry uses the fresh token. |
| Sign-up token leakage via URL / `Referer` / history | `#token=…` stays in browser history or leaks to third-party resources | `extractAndScrubFragmentToken()` reads `#token=` once on mount and immediately calls `window.history.replaceState(null, "", pathname + search)`; `index.html` sets `<meta name="referrer" content="no-referrer">`; Vite dev server & build docs require `Referrer-Policy: no-referrer`; zero third-party scripts. |
| Open redirect via `?return_to=` | Attacker crafts `/login?return_to=https://evil.com` or `//evil.com` or `/\evil.com` | `sanitizeReturnPath()` accepts only relative paths starting with a single `/` (not `//`, not containing `\`, no scheme, no control chars); invalid paths fall back to `/`. |
| Reflected XSS via `?error=` on `/login` | Attacker passes arbitrary text in `/login?error=<script>...` after Google OAuth | `/login` looks up `error` against a strict allowlist map of known `VF_*` OAuth error codes; unknown values are ignored or mapped to a generic safe string. Never renders raw query text or `dangerouslySetInnerHTML`. |
| Email enumeration on Sign up | Showing different UI states for existing vs new emails | `P02` always renders the exact same neutral `CheckEmailState` on `202` regardless of whether an account exists. |
| Secret / credential logging | `console.log(password)` or error object dumps in console | ESLint `no-console: "error"` enforced globally; forms never persist passwords in React Query caches or URL params. |
| CORS / Content-Type mismatch | Sending `Content-Type: text/plain` triggers Fastify 415/400; omitting `credentials: "include"` drops `__Secure-vf_rt` | Centralized in `HttpClient`: sets `Content-Type: application/json` only when a body is provided; always sets `credentials: "include"` on auth endpoints. |

---

## 7. Failure behaviour

- **App boot (`POST /auth/refresh`):** shows a clean layout skeleton while checking session. `401 VF_UNAUTHENTICATED` or `401 VF_REFRESH_REUSED` quietly lands in unauthenticated state (on `VF_REFRESH_REUSED` while previously signed in, clears session and redirects to `/login` with a plain banner explaining the session ended). Network failure / `5xx` shows an inline retryable error banner with `request_id` (if returned) rather than falsely claiming the user is logged out or crashing.
- **Form validation (`400 VF_VALIDATION_FAILED`):** maps `error.details` (`{ field, rule }`) directly under each matching field; unmatched errors display in the form-level `Banner`.
- **Account lockout (`423 VF_ACCOUNT_LOCKED`) & rate limits (`429 VF_RATE_LIMITED`):** reads `Retry-After` header (exposed by S4 CORS) and displays plain wait copy (e.g. `"Too many attempts. Try again in 15 minutes."`).
- **Expired/used sign-up link (`400 VF_TOKEN_INVALID`) on P33:** swaps to `InvalidTokenState` with a primary action back to `/signup` ("Request a new link").
- **Race on sign-up completion (`409 VF_CONFLICT`) on P33:** swaps to `ExistingAccountState` with a primary action to `/login` ("Sign in").
- **Uncaught runtime error / 5xx:** caught by `ErrorBoundary` rendering `E03 Something went wrong` with a copyable `request_id` (when available) and reload button.

---

## 8. Test list (unhappy paths first)

Following `.claude/rules/testing.md` and `docs/architecture/conventions.md §7`:
- Unit & component tests beside each file (`*.test.ts`, `*.test.tsx`).
- Flow integration tests in `apps/dashboard/test/integration/*.int.test.tsx`.
- In-memory `FakeHttpClient` in `apps/dashboard/test/fakes/fake-http-client.ts` (never mock internal modules).
- Coverage gate: **70% minimum lines/branches/functions/statements** across `apps/dashboard/src` (targeting **85%+** on `features/auth/` and `shared/api-client/`).

### Unit tests (`shared/lib`, `shared/api-client`, `features/auth/model`)
1. `sanitizeReturnPath rejects absolute URLs, protocol-relative //evil.com, backslashes, javascript: and control chars`
2. `sanitizeReturnPath allows valid workspace paths with query strings (/w/acme/activity?outcome=blocked)`
3. `extractAndScrubFragmentToken returns null when hash has no token and leaves URL untouched`
4. `extractAndScrubFragmentToken extracts token from #token=… and removes hash via history.replaceState`
5. `extractAndScrubFragmentToken rejects oversized (>43 chars) or non-base64url tokens safely`
6. `HttpClient does not attach Content-Type when request has no body`
7. `HttpClient parses VetofluxErrorJSON, extracts x-request-id and Retry-After seconds`
8. `HttpClient maps network failures and non-JSON 502 responses to retryable VetofluxApiError without throwing raw TypeError`
9. `authStore never writes access_token or user to localStorage or sessionStorage`
10. `authStore deduplicates concurrent refresh calls into a single POST /auth/refresh (prevents VF_REFRESH_REUSED)`
11. `authStore clears session and notifies listeners when refresh returns VF_REFRESH_REUSED`
12. `completeSignUpSchema rejects passwords under 12 chars or over 128 chars and blank or >100-char display names`

### Component tests (`shared/ui` & `features/auth/components`)
13. `FormField links label, input and error text with aria-describedby and aria-invalid when error is present`
14. `Banner renders copyable request_id when provided and never uses dangerouslySetInnerHTML`
15. `PasswordInput toggles visibility with accessible button label`
16. `ErrorBoundary catches child render error and renders E03 with reload action`
17. `SignInPage ignores unknown or injected ?error= query values and renders safe copy for VF_OAUTH_EMAIL_UNVERIFIED and VF_OAUTH_STATE_INVALID`
18. `SignInPage displays VF_INVALID_CREDENTIALS inline without clearing the email field`
19. `SignInPage displays VF_ACCOUNT_LOCKED with Retry-After duration`
20. `SignInPage maps VF_VALIDATION_FAILED field details under email and password`
21. `SignInPage Google button navigates to /api/v1/auth/google/start with sanitized return_to`
22. `SignUpPage shows identical CheckEmailState on 202 and displays Retry-After on 429 VF_RATE_LIMITED`
23. `CompleteSignUpPage makes ZERO API calls on mount even when #token=… is present`
24. `CompleteSignUpPage immediately scrubs #token= from window.location.hash on mount`
25. `CompleteSignUpPage shows InvalidTokenState when no token is in hash or when API returns VF_TOKEN_INVALID`
26. `CompleteSignUpPage shows ExistingAccountState with link to /login on 409 VF_CONFLICT`
27. `CompleteSignUpPage validates password length (<12) before submitting and signs user in on 201`
28. `RequireAuth redirects unauthenticated visitor to /login?return_to=<current path> and renders skeleton while booting`

### Integration flow tests (`test/integration/auth-flows.int.test.tsx`)
29. `boot with valid refresh cookie restores session and renders authenticated landing`
30. `boot with expired/missing cookie lands on /login with return_to preserved`
31. `full email-first sign-up flow: /signup → Check email → /signup/complete#token=… → scrubbed hash → submit → signed in`
32. `full sign-in → sign-out flow: /login → authenticated landing → Sign out → POST /auth/logout → back to /login`
33. `Google callback failure redirect: /login?error=VF_OAUTH_EMAIL_UNVERIFIED → safe banner → user signs in with password`
34. `unknown route renders E01 Not found with link back`

---

## 9. New dependencies (each needs approval)

All versions will respect `pnpm-workspace.yaml` (`minimumReleaseAge: 2880`, `trustPolicy: no-downgrade`, `blockExoticSubdeps: true`).

| Dependency | Kind | Where | Why | Maintenance |
|---|---|---|---|---|
| `react`, `react-dom` (v19) | runtime | `apps/dashboard` | Core UI library (`docs/plan/timeline.md`) | Meta; actively maintained |
| `react-router` (v7, library mode) | runtime | `apps/dashboard` | Client-side routing, loaders/guards, URL tabs (`?tab=…`) | Shopify/Remix; actively maintained |
| `@tanstack/react-query` (v5) | runtime | `apps/dashboard` | Server-state caching, polling, mutations (`service-layouts.md`) | TanStack; actively maintained |
| `zustand` (v5) | runtime | `apps/dashboard` | Lightweight client-only state (memory-only auth store, theme/UI state — no `persist` for auth) | Poimandres; actively maintained |
| `react-hook-form`, `zod`, `@hookform/resolvers` | runtime | `apps/dashboard` | Schema-first form validation (`z.infer` types, inline server `details` error mapping via `setError`) | Actively maintained; familiar from Voymate |
| `lucide-react` | runtime | `apps/dashboard` | 1.5 px stroke outline icons matching `uiux.md` Foundations (Q5) | Actively maintained, tree-shakeable |
| `@vetoflux/errors` (`workspace:*`) | runtime | `apps/dashboard` | Single source of truth for `VF_*` error codes & `VetofluxErrorJSON` | Internal workspace package (zero Node deps) |
| `vite`, `@vitejs/plugin-react` | dev | `apps/dashboard` | SPA bundler & dev server (`CLAUDE.md`) | VoidZero/Vite; actively maintained |
| `@types/react`, `@types/react-dom` | dev | `apps/dashboard` | TypeScript definitions for React 19 | DefinitelyTyped; actively maintained |
| `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom` | dev | `apps/dashboard` | Accessible DOM component & flow testing with Vitest | Testing Library / jsdom; industry standard |
| `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` | runtime (if Q4 = A) | `apps/dashboard` | Self-hosted IBM Plex fonts with zero third-party requests (critical for `P33` "no third-party scripts/assets" privacy rule) | Fontsource; actively maintained |
| `tailwindcss`, `@tailwindcss/vite` (if Q1 = A) | dev | `apps/dashboard` | Utility CSS v4 bound strictly to `@theme` tokens from `uiux.md` (zero hardcoded hex colors) | Tailwind Labs; actively maintained |
| `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y` (if Q6 = A) | dev | root / `apps/dashboard` | Enforces Rules of Hooks and WCAG accessibility at lint time | Meta / JSX-A11y; actively maintained |

Deliberately omitted (compared to Voymate client):
- **`@react-oauth/google`**: not needed; S4 implements server-side OAuth 2.0 + PKCE (`GET /api/v1/auth/google/start`), keeping zero third-party scripts in the dashboard.
- **`axios`**: replaced by a ~120-line typed native `fetch` `HttpClient` behind `HttpClientPort` (zero extra dependency, native `AbortSignal.timeout`, strict error typing, effortless `FakeHttpClient` injection in tests, and exact control over omitting `Content-Type` on empty-body POSTs).
- **`sonner`**: deferred until the first post-auth mutation slice that uses toasts (`dashboard-workspaces`), since auth pages use inline errors and page banners per `uiux.md`.

---

## 10. Verification per step

- Every step from Step 4 onward:
  - `pnpm turbo run typecheck lint test --filter=@vetoflux/dashboard`
  - `pnpm depcruise`
  - `pnpm --filter @vetoflux/dashboard build` (from Step 4 onward, ensuring Vite production bundle succeeds)
- Negative checks (verified manually, never committed):
  - Import `features/auth` from `shared/ui/` → `pnpm depcruise` fails.
  - Import `test/fakes/` from `src/` → `pnpm depcruise` fails.
  - Add `console.log` or `any` → `pnpm turbo run lint --filter=@vetoflux/dashboard` fails.
  - Remove single-flight mutex in `auth.store.ts` → concurrent refresh unit test fails.
  - Remove `history.replaceState` in `fragment-token.ts` → P33 fragment scrub test fails.

---

## 11. Open questions (please answer before approval)

1. **Styling approach:**
   - **(A, recommended)** **Tailwind CSS v4 (`@tailwindcss/vite`) bound strictly to `uiux.md` `@theme` tokens (`tokens.css`)**: familiar from your Voymate client, fast to author, and every color/radius/font comes from semantic tokens (`bg-paper`, `bg-surface`, `border-rule`, `text-ink`, `text-veto`) with zero raw hex values in JSX.
   - **(B)** **CSS Modules + CSS Custom Properties (`tokens.css`)**: zero CSS framework dependency, strictly scoped `.module.css` per component.
2. **Figma URLs:** Please share the Figma file URL(s) for **Vetoflux Library** and **Vetoflux Product** (or the Auth & Foundations frames) so I can inspect the exact variables, component anatomy, and screenshots before implementing Steps 6–13.
3. **Git branch / worktree strategy:** Since your other client is actively working in `/home/nasif/code/vetoflux` on `feat/s4-workspaces`, should I work in a **separate git worktree** on `feat/dashboard-foundation-auth` (off `main`) so your backend checkout is never touched, or wait until you switch branches?
4. **Font loading for IBM Plex Sans & Mono:**
   - **(A, recommended)** Self-host via `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` (zero third-party requests, honors `P33` privacy rule and works offline).
   - **(B)** Load from Google Fonts `<link>` in `index.html`.
5. **Icons:** Approve `lucide-react` (1.5 px outline stroke matching `uiux.md` Foundations, same library as Voymate)?
6. **ESLint React plugins (`eslint.config.js` [HRZ]):** Add `eslint-plugin-react-hooks` and `eslint-plugin-jsx-a11y` scoped to `apps/dashboard/**/*.tsx` (recommended), or keep existing root ESLint rules only?
7. **"Forgot password?" link on P01 Sign in:** S4 has not implemented `POST /auth/password/forgot` or `POST /auth/password/reset` yet (`s4-sign-in` left them out of scope). Should `P01` omit the link until S4 adds those endpoints (recommended, no dead links), or show it disabled with a tooltip?
8. **Dev server port & `DASHBOARD_ORIGIN`:** Vite defaults to `http://localhost:5173`. Confirm your local S4 `DASHBOARD_ORIGIN` is `http://localhost:5173` (and S4 runs on `http://localhost:3000` per `.env.example`), so `__Secure-vf_rt` cookies and S4's strict `Origin` check work out of the box locally.
9. **HTTP transport:** Confirm thin typed native `fetch` `HttpClient` behind `HttpClientPort` (recommended: zero extra dependency, exact control over empty-body POST headers, clean `FakeHttpClient` in tests), or do you prefer `axios`?

---

## Appendix A. Reference comparison with the Voymate client

Mirrors `docs/architecture/conventions.md` Appendix A (Voymate server → Vetoflux backend). We keep the modular feature-sliced architecture and familiar stack from `Second Project/client` (`features/<name>/{components,pages,hooks,validators}`, React Hook Form + Zod, TanStack Query, Zustand, Tailwind v4, Lucide) and upgrade the gaps to Vetoflux's security and maintainability bar:

| Voymate client (`Second Project/client`) | Vetoflux dashboard (`apps/dashboard`) | Why upgraded |
|---|---|---|
| `src/features/user/auth/services/auth.service.ts` | `src/features/auth/api/auth.api.ts` + `auth.types.ts` | Explicit wire types matching S4; no untyped `res.data`; consistent kebab-case naming |
| `src/features/user/auth/hooks/auth.hooks.ts` (one 196-line file mixing API, `router.push`, `toast`, `sessionStorage`) | One hook per file (`hooks/use-sign-in.ts`, etc.); hooks own only server state + store sync | Pages own navigation and inline form errors (`VF_VALIDATION_FAILED` `details` → `setError`), keeping hooks reusable and easy to test |
| `src/features/user/auth/validators/*.schema.ts` | `src/features/auth/validators/*.schema.ts` | Kept! Zod schemas drive both runtime validation and TS types (`z.infer`) |
| `src/lib/api-client.ts` (Axios interceptor firing `/auth/refresh` per 401 without a lock, sending `{}` body, `console.log`, raw `?redirect=`) | `src/shared/api-client/http-client.ts` + single-flight refresh mutex in `features/auth/model/auth.store.ts` | Prevents false `VF_REFRESH_REUSED` session-family revocation on concurrent 401s; omits body/`Content-Type` on `/auth/refresh` & `/auth/logout` for S4 Fastify; sanitizes `return_to` against open redirects; zero `console.log`; injectable `HttpClientPort` for unit/flow tests |
| `src/store/auth.store.ts` (Zustand with `persist` → `localStorage`) | `src/features/auth/model/auth.store.ts` (Zustand **without** `persist`) | Access token and session live in memory only, never `localStorage`/`sessionStorage`; silently restored via `HttpOnly` `__Secure-vf_rt` cookie |
| `@react-oauth/google` third-party client SDK | Plain navigation to S4 `GET /api/v1/auth/google/start?return_to=…` | S4 runs server-side OAuth 2.0 + PKCE; zero third-party scripts in the dashboard |
| Shared `src/components/` + duplicated `Avatar`, `Skeleton`, `DeleteConfirmModal` across sub-features + raw hex colors (`bg-[#0f6e56]`) in JSX | Pure `src/shared/ui/` primitives using only semantic CSS tokens (`--vf-*`) | Single source of truth for every primitive across 33 pages; enforces `uiux.md` Light & Dark modes and bans raw hex values |
| Mixed folder/file casing (`Interfaces/`, `Data/`, `utils/constants/HttpCodes.containts.ts`, `hooks/hooks.ts`) | Strict kebab-case, role suffixes, feature `index.ts` barrels, no catch-all `utils/`/`helpers/` | Enforced automatically by `.dependency-cruiser.cjs` and `dashboard-architecture-reviewer` |
| Untyped `error: any` in `QueryClient` `throwOnError` | `isVetofluxApiError(error)` typed against `@vetoflux/errors` | Satisfies strict ESLint (`no-explicit-any`) and preserves `request_id` + `retryable` for `E03` and inline banners |
