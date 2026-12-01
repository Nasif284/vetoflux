# Current task
Day 1 (Wed 2 Dec) · Monorepo skeleton, contracts and CI
Spec: docs/specs/monorepo-skeleton.md (write it first with /plan-feature)
Branch: chore/monorepo-skeleton
Source: docs/plan/timeline.md, Week 1, Day 1

- [ ] pnpm workspace + Turborepo: apps/ and packages/ folders per docs/architecture/service-layouts.md
- [ ] packages/proto with buf.yaml, buf.gen.yaml; `pnpm buf generate` works
- [ ] packages/config, errors, logger stubs (config validates env and fails closed)
- [ ] docker-compose.yml: Postgres, Redis, Kafka, ClickHouse with health checks
- [ ] `pnpm depcruise` and `uv run lint-imports` run and pass on the empty skeleton
- [ ] GitHub Actions on pull requests: install, typecheck, lint, test, depcruise, gitleaks
- [ ] /review, then /ship-check, then PR

Notes for the next session:
- Read the morning journal in docs/learning/ before starting.
