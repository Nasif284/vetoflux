---
name: plan-feature
description: Plan a feature into a spec with steps, threats and a test list before any code. Use when starting a task from the timeline.
argument-hint: "[task description]"
disable-model-invocation: true
---
Plan this task: $ARGUMENTS

1. Delegate to the `planner` subagent with the task text.
2. Show me the spec path, the step list and the open questions. Stop and wait.
3. When I approve, copy the step list into `docs/tasks/CURRENT.md` as a checklist with the
   spec path at the top.
