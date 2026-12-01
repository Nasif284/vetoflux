---
name: review
description: Run code review and security review on the branch in fresh contexts and merge findings.
disable-model-invocation: true
---
Changed files on this branch:
!`git diff --stat origin/main...HEAD`

1. Start `code-reviewer` and `security-reviewer` in parallel. Give each the spec path from
   `docs/tasks/CURRENT.md`. They must not see this conversation's reasoning.
2. Merge their findings into one table, ordered by severity, duplicates removed.
3. For each blocker/critical/high: propose the fix, but don't apply it until I say which ones.
4. List any changed paths that fall in the "Human-review zones" in CLAUDE.md, so I review
   those lines myself.
