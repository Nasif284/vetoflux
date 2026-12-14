# Current task
Spec: docs/specs/s4-openapi.md (approved 10 Dec 2026, with `@nestjs/swagger`) · Branch: `feat/s4-openapi`
Finished tasks live in git history (workspaces: PR #10, sign-in: PR #9, foundation: PR #7,
testkit-postgres: PR #6).

## s4-openapi
Generate `apps/control-plane/openapi.json` from the controllers; CI fails when it is stale.
Blocks Gate A of `docs/tasks/DASHBOARD_CURRENT.md` (worktree `../vetoflux-dashboard`).

[HRZ] = touches a human-review zone · [DEP] = needs dependency approval first (approved)

- [x] 1. Add `@nestjs/swagger`; tests 2 (every route documented) and 3 (no docs route served)
      failing [DEP][HRZ: package.json, lockfile, pnpm-workspace.yaml]
      (10 Dec 2026: test 2 failed on the missing builder, then passed with it: Swagger lists
      every controller route on its own, so steps 2–3 add a test that each operation documents
      its body, responses and errors. Test 3 passes from the start; it guards against anyone
      serving the document later. `@scarf/scarf`'s install script, analytics only, is refused
      in pnpm-workspace.yaml.)
- [x] 2. `@ApiProperty` and response docs: identity schemas and controllers [HRZ: identity,
      shared/interface/http]
      (10 Dec 2026: `@ApiErrors(...codes)` takes catalog codes and finds their HTTP status;
      VF_INTERNAL is always added. Response shapes stay interfaces (presenters build literals);
      a `…Doc` class `implements` each one and carries the docs under the same schema name.
      Every `@ApiProperty` needs an explicit `type`: S4 has no emitDecoratorMetadata. Step 3
      adds the workspace rows to IDENTITY_CONTRACTS' list and a test that every documented
      operation has a contract row.)
- [x] 3. The same for workspaces and health
      (10 Dec 2026: the contract table moved to test/e2e/fixtures/openapi-contracts.ts and covers
      all 20 routes: auth scheme, path/query/header parameters, body, success and other
      responses, exact error codes. A test now fails when a documented route has no row, or a
      parameter has no type. Enums come from the domain's own lists (ROLES, FAIL_MODES…).)
- [x] 4. Generator script, `openapi.json`, tests 1 (up to date) and 4 (real responses match)
      (10 Dec 2026: the generator is src/main-openapi.ts (since 14 Dec: src/openapi/main.ts), not scripts/: Node cannot run the
      decorated sources, so it is compiled with the app; spec §2 updated. Test 4 checks real
      responses against the committed file with closed objects: an undocumented field fails.
      A self-test proves the checker catches extra, missing and wrong-type fields. Both tests
      were seen failing when one field was removed from openapi.json. 24 files already on main
      fail `prettier --check`; not touched here.)
- [x] 5. CI check [HRZ: .github/]
      (10 Dec 2026: a step in the node job regenerates openapi.json and fails on any diff,
      naming the command to run. Seen failing after a description change without regenerating,
      and passing once regenerated. Test 1 also runs in the integration job.)
- [x] 6. /review, /ship-check, PR
      (10 Dec 2026: /review skipped at the user's request. /ship-check: semgrep flagged the
      test-only RegExp built from openapi.json patterns; suppressed on that line with a reason.)

Notes for the next session:
- When this PR is merged: rebase `feat/dashboard-foundation-auth` onto main and set
  "Gate A: open" in `docs/tasks/DASHBOARD_CURRENT.md`.
- Still open from PR #10's review: rows 3 (names in invite emails), 5 (`created_by` ON DELETE),
  7 (`fail_mode_read_tools` default), 14 (IP in the ledger), 19 (self-leave); follow-ups 8
  (invites), 9–12, 15–18, 20–22 and the nits.
- Carried over from sign-in, still open: review item 7, the per-IP / canonical-mailbox rate
  limit (sign-in Q11), the foundation e2e title "with the default deny-all authenticator…", the
  Argon2 timeout flake, the lock-key lower-casing, and the review of `.claude/rules/comments.md`
  [HRZ: .claude/]. The real-browser cookie check moves to dashboard step 12.
- Refresh with the same cookie from two places at once revokes the session (seen 10 Dec 2026).
  The dashboard serialises refreshes; a short backend grace window is a possible follow-up.
- Commit f6cbe97 (Terraform must revoke TEMP, docs/plan/timeline.md) is only on
  `feat/s4-sign-in-part2`, not on main.
