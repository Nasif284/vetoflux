#!/usr/bin/env bash
# Stop: before Claude finishes a turn that changed code, typecheck the changed apps.
# Exit 2 sends the errors back so Claude keeps working instead of claiming "done".
input=$(cat)
# Avoid loops: if this Stop already came from a hook block, let it finish.
[ "$(echo "$input" | jq -r '.stop_hook_active')" = "true" ] && exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0
[ -x node_modules/.bin/turbo ] || exit 0   # skeleton not built yet
git diff --quiet HEAD -- apps packages 2>/dev/null && exit 0   # nothing changed

out=$(pnpm turbo run typecheck --filter='...[HEAD]' --output-logs=errors-only 2>&1) || {
  echo "Typecheck fails on changed code. Fix it before finishing:" >&2
  echo "$out" | tail -40 >&2
  exit 2
}
exit 0
