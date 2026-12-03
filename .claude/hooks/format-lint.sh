#!/usr/bin/env bash
# PostToolUse (Edit|Write): format and lint the edited file; feed lint errors back to Claude.
file=$(jq -r '.tool_input.file_path // empty')
[ -z "$file" ] || [ ! -f "$file" ] && exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0
# Before the monorepo skeleton exists (Day 0/1), there is nothing to run yet.
[ -d node_modules ] || [ -f pyproject.toml ] || exit 0

case "$file" in
  *.ts|*.tsx|*.js|*.json|*.md|*.yaml|*.yml)
    [ -x node_modules/.bin/prettier ] && pnpm exec prettier --write "$file" >/dev/null 2>&1
    if [[ "$file" == *.ts || "$file" == *.tsx ]] && [ -x node_modules/.bin/eslint ]; then
      out=$(pnpm exec eslint --max-warnings=0 "$file" 2>&1) || { echo "$out" >&2; exit 2; }
    fi ;;
  *.py)
    command -v uv >/dev/null || exit 0
    # Each Python service is its own uv project (spec Q11), so run ruff inside the service
    # that owns the file, with that service's settings. Files outside apps/<svc>/ are skipped.
    rel="${file#"$CLAUDE_PROJECT_DIR"/}"
    [[ "$rel" =~ ^apps/([^/]+)/ ]] || exit 0
    svc="apps/${BASH_REMATCH[1]}"
    [ -f "$svc/pyproject.toml" ] || exit 0
    uv run --directory "$svc" ruff format "$file" >/dev/null 2>&1
    out=$(uv run --directory "$svc" ruff check "$file" 2>&1) || { echo "$out" >&2; exit 2; } ;;
esac
exit 0
