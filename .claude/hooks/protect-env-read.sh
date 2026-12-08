#!/usr/bin/env bash
# PreToolUse (Read): block reading secrets. Same rule as protect-files.sh, for reads only.
input=$(cat)
file=$(echo "$input" | jq -r '.tool_input.file_path // empty')
[ -z "$file" ] && exit 0
rel="${file#"$CLAUDE_PROJECT_DIR"/}"

# One exception (spec Q15): the root .env.example, a committed template with fake local values.
# Exact path only, and never through a symlink, which could point at the real .env.
if [ "$rel" = ".env.example" ]; then
  if [ -L "$file" ]; then
    echo "Blocked: $rel is a symlink." >&2; exit 2
  fi
  exit 0
fi

case "$rel" in
  .env|.env.*|*/.env|*/.env.*|*secrets*|*.pem|*.key)
    echo "Blocked: $rel holds secrets. Read .env.example instead." >&2; exit 2 ;;
esac
exit 0
