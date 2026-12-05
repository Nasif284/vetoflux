#!/usr/bin/env bash
# PreToolUse (Bash): block dangerous or secret-leaking commands.
cmd=$(jq -r '.tool_input.command // empty')

deny() { echo "Blocked: $1" >&2; exit 2; }

[[ "$cmd" =~ rm[[:space:]]+-[a-zA-Z]*r[a-zA-Z]*f|rm[[:space:]]+-[a-zA-Z]*f[a-zA-Z]*r ]] && deny "recursive force delete."
[[ "$cmd" =~ git[[:space:]]+push.*(--force|-f([[:space:]]|$)) ]] && deny "force push."
[[ "$cmd" =~ git[[:space:]]+push.*(main|master) ]] && deny "push to main. Open a PR."
[[ "$cmd" =~ git[[:space:]]+(reset[[:space:]]+--hard|clean[[:space:]]+-[a-z]*f) ]] && deny "destructive git command."
if [[ "$cmd" =~ (cat|less|head|tail|grep|printenv|env)([[:space:]].*)?(\.env|secrets|\.pem|\.key|AWS_SECRET) ]]; then
  # One exception (spec Q15): the root .env.example (fake values only), when the whole command
  # is a plain read of that one file. Anything more (globs, braces, quotes, a second file,
  # a pipe) stays blocked, because each of those can reach the real .env.
  [[ "$cmd" =~ ^[[:space:]]*(cat|head|tail)[[:space:]]+(\./)?\.env\.example[[:space:]]*$ ]] \
    || deny "reading secrets."
fi
[[ "$cmd" =~ (--no-verify|SKIP_TESTS|--passWithNoTests) ]] && deny "skipping checks."
[[ "$cmd" =~ (prisma[[:space:]]+migrate[[:space:]]+reset|DROP[[:space:]]+(TABLE|DATABASE)) ]] && deny "destroying data. Ask the user."
[[ "$cmd" =~ (npm|pnpm|yarn)[[:space:]]+(add|install[[:space:]]+[^-])|uv[[:space:]]+add|pip[[:space:]]+install ]] && deny "new dependency. Ask the user first and explain why."
exit 0
