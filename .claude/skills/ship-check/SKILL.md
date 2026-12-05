---
name: ship-check
description: Final gate before opening a PR. Runs every check and writes the PR description.
disable-model-invocation: true
allowed-tools: Bash(pnpm turbo run *) Bash(uv run *) Bash(git *) Bash(pnpm depcruise*) Bash(gitleaks *) Bash(semgrep *)
---
1. Run on everything changed since origin/main:
   - `pnpm turbo run typecheck lint test --filter=...[origin/main]`
   - Python services touched: `uv run ruff check . && uv run mypy .`, then `uv run pytest`
     (coverage gate is in pyproject) only if the service has `tests/**/test_*.py`; otherwise
     report "pytest not run: no test files yet (spec Q6)", as CI does. A missing `tests/`
     folder is a failure.
   - `pnpm depcruise` and `uv run lint-imports` in touched Python services
   - `gitleaks detect --no-banner` and `semgrep --config auto --error` on changed files
2. Confirm every step in `docs/tasks/CURRENT.md` is ticked and /review had no open
   blocker/critical/high.
3. If anything fails, stop and report. Don't fix silently.
4. If all pass, write the PR description: spec link, what changed, tests added, security
   notes, human-review zones touched, how to verify manually.
