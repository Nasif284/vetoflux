# Plan docs

Read-only copies of the plan docs, exported 2026-12-01, so Claude Code can read them.
The live versions stay in Claude Docs; when a doc changes, re-export it in the same PR
as the code that follows it.

| File | Source doc |
|---|---|
| hld.md | System Design & High-Level Design |
| modules.md | Module & Microservices Plan |
| api.md | API design |
| uiux.md | UI/UX design |
| timeline.md | Four-week timeline (week and day checklist) |
| db/conventions.txt | Database Design · Conventions |
| db/s4-control-plane.md | Database Design · S4 Control Plane (Postgres vf_control) |
| db/s1-redis.txt | Database Design · S1 Gateway Redis keyspace |
| db/events.txt | Database Design · Event schemas (Kafka, Protobuf) |
| db/s3-approvals.txt | Database Design · S3 Approval Service |
| db/s5-audit.txt | Database Design · S5 Audit Ledger |
| db/s6-insights.txt | Database Design · S6 Insights |
| db/cross-service-sync.txt | Database Design · Cross-service sync |

The `.txt` files are text exports (tables are laid out in columns). If you want them as
Markdown, open the doc tab and use Export → Markdown, then replace the file.
