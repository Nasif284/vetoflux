# Current task
Spec: docs/specs/s4-workspaces.md (approved 9 Dec 2026) · Branch: `feat/s4-workspaces`
Finished tasks live in git history (sign-in: PR #9, foundation: PR #7, testkit-postgres: PR #6).

## s4-workspaces
Workspaces, members and invites; email outbox worker
(timeline.md Week 1, Day 3).

[HRZ] = touches a human-review zone · [DEP] = needs dependency approval first

Open questions spec §12 Q1–Q28: all answered 9 Dec 2026 (Q9, Q13, Q26 differ from the draft;
Q26 brings `Idempotency-Key` into steps 12, 19, 25, 28, 35, 37, 43; spec §3.9 needs your review).

Prerequisites
- [x] 1. docs: settle the plan docs (after the open questions are answered): db doc, api.md,
      uiux.md, conventions.md §3.3 if Q2 = B
- [x] 2. errors: `VF_LAST_OWNER` (409) and `VF_INVITE_EXPIRED` (410)
- [x] 3. shared: move shared value objects and system adapters [HRZ: identity] (Q2)
- [x] 4. workspaces: move authorization out of identity [HRZ: identity, app.module.ts,
      app-overrides.ts] (Q1)
- [x] 5. identity: `GetUserProfile` [HRZ: identity]

Domain (workspaces)
- [x] 6. workspaces: value objects
- [x] 7. workspaces: `Workspace` and `Membership` entities
- [x] 8. workspaces: `OwnershipRules` (Q4)
- [x] 9. workspaces: `Invite` entity and `Membership.fromInvite`

Domain (email delivery)
- [x] 10. email-delivery: `EmailTemplate`, `EmailPayload`, `OutboundEmail`, `RetryPolicy` (Q18, Q20)
- [x] 11. email-delivery: `EmailComposer` (Q21)

Use cases (ports, fakes and failing tests first, via /new-use-case)
- [x] 12. workspaces: `CreateWorkspace` + transaction, workspace and config-change outbox ports (Q15)
- [x] 13. workspaces: `ListMyWorkspaces` and `GetWorkspace` (Q24)
- [x] 14. workspaces: `GetCurrentUser` + `UserDirectory` port
- [x] 15. workspaces: `AuthorizeWorkspaceAction` denies inactive workspaces (Q14)
- [x] 16. workspaces: `ListMembers` + `MemberProfileRepository` port
- [x] 17. workspaces: `ChangeMemberRole`
- [x] 18. workspaces: `RemoveMember`
- [x] 19. workspaces: `CreateInvite` (Q10, Q11)
- [x] 20. workspaces: `ListInvites`
- [x] 21. workspaces: `CancelInvite`
- [x] 22. workspaces: `AcceptInvite` (Q5, Q8, Q9)
- [x] 23. email-delivery: `DeliverQueuedEmails` + ports and fakes

Contracts
- [x] 24. events: `ConfigChanged` proto [HRZ: *.proto] (Q15 = in)

Outbound adapters
- [x] 25. prisma: workspaces migration, RLS tests first [HRZ: migrations]
- [x] 26. prisma: email-delivery migration and the `s4_system` login [HRZ: migrations]
      (also `system_jobs` on `outbox_events`: moved here from step 25, because
      `CREATE POLICY … TO s4_system` needs the login to exist)
- [x] 27. shared: email payload codec; identity's outbox adapter moved onto it [HRZ: identity]
- [x] 28. workspaces: Prisma workspace, membership and idempotency-key repositories; row-lock
      grant migration [HRZ: migrations] (transaction moved to step 30, decided 9 Dec 2026)
- [x] 29. workspaces: Prisma invite repository, invite email outbox, member profiles
- [x] 30. workspaces: Prisma config-change outbox and `PrismaWorkspacesTransaction`
      [HRZ: package.json, lockfile, migrations] (Q15; `invite_workspace` policy, 9 Dec 2026)
- [x] 31. workspaces: `IdentityUserDirectory`
- [x] 32. email-delivery: Prisma outbound-email repository and transaction (`SKIP LOCKED`)
- [x] 33. email-delivery: `SmtpEmailSender` (`nodemailer`, Mailpit) [DEP][HRZ: package.json, lockfile] (Q16 = A)

Inbound adapters
- [x] 34. shared: `@CurrentWorkspace()` [HRZ: shared/interface/http]
- [x] 35. workspaces: workspaces controller, schemas, presenters, cursor
- [x] 36. workspaces: members controller
- [x] 37. workspaces: invites controller and invite-acceptance controller
- [x] 38. workspaces: me controller
- [x] 39. email-delivery: `DeliverQueuedEmailsJob` poll loop

Wiring
- [x] 40. workspaces: module wiring and config [HRZ: app.module.ts] (decided 9 Dec 2026:
      `AuthorizeWorkspaceAction` reads the role through `asUser`; invite path and Q11 limits are
      module constants; `WorkspacesModule.register({ identity, memberships? })` so the app builds
      identity once; e2e fake authorizers know the real actions)
- [x] 41. app: bind and import `WorkspacesModule`, e2e suites [HRZ: app.module.ts, app-overrides.ts]
      (binding done in step 40; e2e §8 tests 11–13 and the worker half of 10 move to step 42)
- [x] 42. email worker: entry point, module, config, start script, worker e2e and log scan
      [HRZ: startup check, package.json, identity] (decided 10 Dec 2026: SMTP_* names, exit 1 when
      the database is unreachable at startup; identity's sign-up payloads gain link_expires_at,
      the missing half of Q20)
- [x] 43. clean-up jobs for `signup_requests` and `invites` [HRZ: migrations, identity]
      (Q22 = in; also `email_outbox` and `idempotency_keys`) (decided 10 Dec 2026: a retention
      module in the email worker; age rules repeated in s4_system's RLS policies; hourly, batches
      of 1,000; the email-delivery RLS test now pins an exact allowlist of s4_system's rights)
- [x] 44. /review, /ship-check, one PR (Q23): PR #10
      /review done 10 Dec 2026: no blocker/critical/high. Fixed: rows 1 (+8 for workspaces),
      2, 4, 6, 13 (commits 92f362d..6385089; new migrations 20261210000001 and 20261210000002
      [HRZ: migrations]). Waiting on your decision: rows 3 (names in invite emails), 5
      (`created_by` ON DELETE), 7 (`fail_mode_read_tools` default), 14 (IP in the ledger),
      19 (self-leave). Open as follow-ups: rows 8 (invites), 9–12, 15–18, 20–22 and the nits.
      /ship-check 10 Dec 2026 also fixed: semgrep bidi characters in the composer (6ce576d) and
      a nodemailer timeout stored as provider_unavailable, which made an SMTP test flaky (b4faa94).

Notes for the next session:
- Read the morning journal in docs/specs/ before starting.
- Carried over from sign-in, still open: review item 7 (outbox link tied to the sign-up request;
  see Q20 here), the per-IP / canonical-mailbox rate limit (sign-in Q11), the foundation e2e
  title "with the default deny-all authenticator…", the Argon2 timeout flake, the lock-key
  lower-casing (sign-in step 44), the real-browser cookie check, and the review of
  `.claude/rules/comments.md` [HRZ: .claude/].
- Commit f6cbe97 (Terraform must revoke TEMP, docs/plan/timeline.md) is only on
  `feat/s4-sign-in-part2`, not on main.
