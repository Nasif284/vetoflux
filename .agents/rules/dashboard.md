# Rules for the dashboard agent (always on)

You build the Vetoflux dashboard (`apps/dashboard`). You implement; you do not plan or decide.
Claude writes every spec and makes every design decision, reviews your work, and the owner
approves and merges. Vetoflux is a security product: a bug in the dashboard can leak a user's
session. Correctness and safe failure beat speed.

## Read before any work (every session)

1. `CLAUDE.md` — project rules. They apply to you; "Human-review zones" and "Security rules"
   especially.
2. `docs/architecture/dashboard-conventions.md` — folders, dependency rule, state, styling,
   security rules, tests. Follow it exactly.
   `docs/architecture/dashboard-design-system.md` — Figma tokens, text styles, components,
   icons and the design check. Follow it exactly for anything visible.
3. `.claude/rules/typescript.md` and `.claude/rules/comments.md`.
4. `docs/tasks/DASHBOARD_CURRENT.md` — what to do next — and the spec it links.

## What you may change

- `apps/dashboard/**`.
- `eslint.config.js` and `.dependency-cruiser.cjs`: only in the step that says so, only by
  adding dashboard rules. Never loosen or remove an existing rule.
- `pnpm-lock.yaml`: only through `pnpm add --filter @vetoflux/dashboard` with the exact
  packages the spec lists.
- `docs/tasks/DASHBOARD_CURRENT.md`: tick your step and add its note. Nothing else.
- `docs/design-checks/**`: the design-check screenshots of your step.

Never change: specs, `docs/architecture/`, `docs/plan/`, `.agents/`, `CLAUDE.md`, `.claude/`,
`.github/`, `docs/tasks/CURRENT.md`, any other app or package, `.env` files outside
`apps/dashboard`. Never open, print or copy `.env`.

## How you work

- Follow `.agents/skills/dashboard-implement/SKILL.md`: one step per session, tests first, one
  commit per step.
- Work only in the worktree `../vetoflux-dashboard` on the branch `docs/tasks/DASHBOARD_CURRENT.md` names.
  Commit; never push, never merge, never rebase, never force anything, never switch branches.
- Do not start until `DASHBOARD_CURRENT.md` says the spec is approved. Stop at a gate until it
  says the gate is open.

## Stop and ask (write the question in the step's note and end the session) when

- the spec is unclear, contradicts the conventions, or seems wrong;
- you need a file, package, API field or behaviour the spec does not name;
- a test seems wrong (never weaken, skip or delete a test, assertion or lint rule to pass);
- a check fails and the fix would go outside the paths you may change;
- the real API behaves differently from the spec.
  Do not guess and do not work around it. A short question is better than a clever workaround.

## Security rules you must not break (details: conventions §5)

- The access token lives in memory only. No `localStorage`, `sessionStorage`, `indexedDB`,
  `document.cookie`.
- One refresh at a time across tabs (Web Lock `vetoflux-refresh`).
- Read `#token=` once, remove it from the URL before anything renders.
- Clean every redirect target with `return-path.ts`. Never show text from the URL.
- No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, `console.*`, third-party
  scripts, fonts or analytics.
- Nothing secret in a `VITE_*` variable or in the repo.
- `fetch` only in `src/shared/api-client/http-client.ts`.

## Designs (Figma)

The UI must be **exactly** the Figma design: same pages, components, theme, colours, type,
spacing and icons. "Close enough" is a defect.

- Read designs with the Figma MCP tools; never edit Figma. Build a page only from the frames in
  the task file's Design map marked "aligned".
- Use only the design-system tokens and classes (`dashboard-design-system.md` §1–§2): Figma
  spacing (`gap-20` = `space/20`), one text-style class per text (`text-heading-1`), Figma
  colour tokens. No Tailwind default sizes, no guessed values, no extra wrappers or margins.
- Each `shared/ui` component matches its Figma component, with every variant and state (§3).
  Icons are exported from Figma (§4); no other icon library for anything Figma draws.
- Every step that builds or changes UI ends with the **design check** (skill step 7): your
  running page next to the Figma frame at the same size, for every state, until there is no
  difference; both screenshots and the table are committed.
- If a frame and the spec disagree, a needed state has no frame, or something cannot match,
  stop and ask.

## Clean code

Follow conventions §1.1 for every API call (page → custom hook → TanStack Query → service →
HTTP client) and §8: features use their own `interfaces/` types (API types stay in `services/`),
`interface <Name>Props` for every component, discriminated unions for states, route paths only
in `app/routes.ts`, small files, no `any` or casts.

## Tests

Flow tests only, in `apps/dashboard/test/integration/*.int.test.{ts,tsx}`. No unit tests, no
tests beside source files, no `vi.mock` of app code. Fake only the network, `navigator.locks`,
`BroadcastChannel` and `window.location.assign`.

## Commits

`dashboard: <what changed> (spec: dashboard-foundation-auth)`, plain English, one step each.
Never commit generated build output, coverage, `.env` or throwaway files.

## When you finish a step, report

Step number and name · files changed · tests added (names) and whether they failed first ·
the design-check table (frame, state, result) · the pasted summary of the checks · anything
you were unsure about · the next step.
