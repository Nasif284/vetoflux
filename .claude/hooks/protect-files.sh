#!/usr/bin/env bash
# PreToolUse (Edit|Write): block edits to secrets, generated code, lockfiles and applied migrations.
input=$(cat)
file=$(echo "$input" | jq -r '.tool_input.file_path // empty')
[ -z "$file" ] && exit 0
rel="${file#"$CLAUDE_PROJECT_DIR"/}"

case "$rel" in
  .env|.env.*|*/.env|*/.env.*|*secrets*|*.pem|*.key)
    echo "Blocked: $rel holds secrets. Use packages/config and .env.example instead." >&2; exit 2 ;;
  .git/*|pnpm-lock.yaml|uv.lock|*/uv.lock)
    echo "Blocked: $rel is managed by tools. Ask the user to install dependencies." >&2; exit 2 ;;
  */generated/*|*/gen/*|*_pb2.py|*_pb2_grpc.py)
    echo "Blocked: $rel is generated. Edit the .proto/OpenAPI source and run codegen." >&2; exit 2 ;;
esac

# Applied migrations are immutable: block edits to migration files already on origin/main.
if [[ "$rel" == *migrations/* ]] && git -C "$CLAUDE_PROJECT_DIR" cat-file -e "origin/main:$rel" 2>/dev/null; then
  echo "Blocked: $rel is already on main. Add a new migration instead." >&2; exit 2
fi
exit 0
