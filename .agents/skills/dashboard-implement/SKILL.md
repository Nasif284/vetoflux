---
name: dashboard-implement
description: Implement the next unchecked step of docs/tasks/DASHBOARD_CURRENT.md, tests first, one commit.
---

# Implement the next dashboard step

1. Read `.agents/rules/dashboard.md`, `docs/tasks/DASHBOARD_CURRENT.md` and the spec it links.
   If the spec is not approved, or the next step is behind a closed gate, stop and say so.
2. Pick the first unchecked step. Do only that step. If the "Review rounds" list has unchecked
   fix steps, those come first.
3. Check you are in `../vetoflux-dashboard` on `feat/dashboard-foundation-auth` with a clean
   working tree (`git status`). If not, stop and say so.
4. If the step names tests: write them first in `apps/dashboard/test/integration/`, run them,
   and confirm each fails for the right reason (the behaviour is missing, not a typo or a
   broken import). Paste the failure lines in your notes.
5. Write the smallest clear code that makes them pass, following
   `docs/architecture/dashboard-conventions.md`. Add a short `Security:` comment where the
   reason for the code is a security one. If the step uses Figma, read the design first with
   the Figma tools and record the frame or variable names you used.
6. Run the checks from the root:
   ```
   pnpm turbo run typecheck lint test --filter=@vetoflux/dashboard
   pnpm --filter @vetoflux/dashboard build
   pnpm depcruise
   ```
   All must pass. Do not change a test, a lint rule or a layer rule to make them pass; stop and
   ask instead.
7. Tick the step in `DASHBOARD_CURRENT.md` and add one note: what you did, the checks' summary
   lines, and anything Claude should look at.
8. Make one commit: `dashboard: <what changed> (spec: dashboard-foundation-auth)`. Show
   `git show --stat HEAD`.
9. Stop. Report as described at the end of `.agents/rules/dashboard.md`. Do not start the next
   step in the same session.
