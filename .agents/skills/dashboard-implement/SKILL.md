---
name: dashboard-implement
description: Implement the next unchecked step of docs/tasks/DASHBOARD_CURRENT.md, tests first, exact to Figma, one commit.
---

# Implement the next dashboard step

1. Read `.agents/rules/dashboard.md`, `docs/tasks/DASHBOARD_CURRENT.md`, the spec it links and,
   for any step that touches UI, `docs/architecture/dashboard-design-system.md`.
   If the spec is not approved, or the next step is behind a closed gate, stop and say so.
2. Pick the first unchecked step. Do only that step. If the "Review rounds" list has unchecked
   fix steps, those come first.
3. Check you are in `../vetoflux-dashboard` on `feat/dashboard-foundation-auth` with a clean
   working tree (`git status`). If not, stop and say so.
4. **Read the design first** (any step that builds or changes UI). For every Figma frame the
   step's Design map row links, and every state frame in that section:
   - take `get_screenshot` of the frame and `get_design_context` (or a node dump) of it;
   - write a **build sheet** in your notes: each Figma node (name, id) → the element or
     `shared/ui` component it becomes → its classes, taken from the design-system mappings
     (text style, colour token, gap, padding, radius, size). No value may be guessed; if a node
     has a value with no token and no exact number, stop and ask;
   - a `shared/ui` component is built from its Figma main component (Components page `1:6`)
     with every variant and state (design system §3); an icon is exported from Figma (§4).
5. **Tests first** if the step names tests: write them in `apps/dashboard/test/integration/`,
   run them, and confirm each fails for the right reason (the behaviour is missing, not a typo
   or a broken import). Paste the failure lines.
6. Write the smallest clear code that makes them pass, following
   `docs/architecture/dashboard-conventions.md` and the build sheet exactly. Add a short
   `Security:` comment where the reason for the code is a security one.
7. **Design check against Figma** (any step that builds or changes UI; never skipped):
   - run the app (`pnpm --filter @vetoflux/dashboard dev`, against the local API) and open each
     page at **1440×900**; auth pages also at **375** wide;
   - reach every state that has a frame (wrong password, locked, field errors, link expired…)
     through the local API or the URL. A state you cannot reach: list it in the note;
   - screenshot the page; take the Figma frame's screenshot at the same size;
   - compare them side by side, region by region: layout and position, spacing, sizes, text
     (copy, style, colour), icons, borders, radius, shadows, light/dark areas. Every difference
     in design system §6 is a defect: fix it and compare again until there is **none**;
   - save both images: `docs/design-checks/<spec>/<frame-name>/figma.png` and `app.png`
     (plus `app-375.png` for auth pages);
   - add to the step note a table: `Frame | Figma node | State | Differences found → fixed |
Result`. Result is "matches" only when nothing is left. If something cannot match (a spec
     rule, a browser limit), stop and ask; never commit a known difference.
8. Run the checks from the root:
   ```
   pnpm turbo run typecheck lint test --filter=@vetoflux/dashboard
   pnpm --filter @vetoflux/dashboard build
   pnpm depcruise
   ```
   All must pass (coverage: see the task file). Do not change a test, a lint rule or a layer
   rule to make them pass; stop and ask instead.
9. Tick the step in `DASHBOARD_CURRENT.md` and add one note: what you did, the build sheet
   summary, the design-check table, the checks' summary lines, and anything Claude should look
   at.
10. Make one commit: `dashboard: <what changed> (spec: dashboard-foundation-auth)`, including
    the design-check images. Show `git show --stat HEAD`.
11. Stop. Report as described at the end of `.agents/rules/dashboard.md`. Do not start the next
    step in the same session.
