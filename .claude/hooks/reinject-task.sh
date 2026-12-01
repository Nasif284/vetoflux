#!/usr/bin/env bash
# SessionStart (compact|resume): put the current task back into context after compaction.
f="$CLAUDE_PROJECT_DIR/docs/tasks/CURRENT.md"
[ -f "$f" ] || exit 0
echo "Current task (docs/tasks/CURRENT.md):"
cat "$f"
echo
echo "Branch: $(git -C "$CLAUDE_PROJECT_DIR" branch --show-current)"
git -C "$CLAUDE_PROJECT_DIR" status --short | head -20
