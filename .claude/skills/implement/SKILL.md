---
name: implement
description: Implement the next unchecked step of docs/tasks/CURRENT.md test-first.
disable-model-invocation: true
---
Current task:
!`cat docs/tasks/CURRENT.md`

1. Read the spec linked at the top. Pick the first unchecked step only.
2. If the step has no tests yet, delegate to `test-author` for that step's test cases and
   confirm they fail for the right reason.
3. Write the smallest code that makes them pass. Follow CLAUDE.md and the rules.
4. Run typecheck, lint and tests for touched apps; paste the summary.
5. Tick the step in CURRENT.md, then make one commit:
   `<app>: <what> (spec: <slug>)`. Stop and show me the diff stat.
