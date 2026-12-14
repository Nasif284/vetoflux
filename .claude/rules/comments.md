---
paths:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.py"
---
# Comment rules
Names, types and small functions carry the meaning. A comment says only what the code cannot.

## Write a comment for
- **Why, not what:** a security reason, a non-obvious constraint, an ordering that matters, a
  workaround for a library bug (with a link).
- **An exported contract** whose name does not say everything: units, what `null` means, what it
  throws. One-line TSDoc (`/** … */`) or a docstring, on ports and `packages/*` exports only.

## Never write
- Comments that repeat the code (`// hash the password`), narrate steps, or label sections
  (`// ---- helpers ----`).
- File header banners. The file name and folder already say what the file is.
- History or planning: "added for X", "was Y before", spec step numbers, task or timeline days.
  Git, `docs/specs/` and `docs/tasks/` hold those.
- Commented-out code.
- A `TODO` without a reference: write `TODO(<spec or issue>): …`.

## Form
- Strictly one line, on the line above the code it explains, within the 100-column limit. Never
  two `//` lines in a row and never a multi-line `/* */` or `/** */` block. Reasoning that does
  not fit goes in the spec, and the comment links to it: `// See docs/specs/s4-sign-in.md §3.4`.
- Lint directives are their own line, directly above the code, and may pass 100 columns. An
  eslint directive carries its reason after `--` (`// eslint-disable-next-line rule -- reason`),
  never in a comment line above it. `nosemgrep` has no reason syntax, so it alone may have one
  comment line above it.
- Start security comments with `Security:` so reviewers can find them with one search:
  `// Security: same Argon2 cost for unknown emails, so timing does not reveal which exist.`
- TypeScript: `//` for why-comments, `/** */` only on exported API. Python: `#`, and docstrings
  on public functions only.
- Tests: the test name is the documentation. Comment only a non-obvious setup.
