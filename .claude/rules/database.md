---
paths:
  - "**/prisma/**"
  - "**/migrations/**"
  - "**/alembic/**"
---
# Database and migration rules
- Follow `docs/plan/db-design.md` exactly: names, types, indexes, RLS policies. If the spec
  and the doc disagree, stop and ask.
- Never edit a migration that has been applied; add a new one.
- Every migration must be reversible or state in a comment why not.
- RLS policies, partitions, partial indexes and triggers go as raw SQL in the Prisma
  migration file (Prisma schema can't express them).
- Audit tables: no UPDATE/DELETE grants to the app role.
- Money is integer micros (`bigint`), times are `timestamptz` in UTC.
