---
paths:
  - "**/*.py"
---
# Python rules
- Python 3.12, full type hints, `mypy --strict` clean, `ruff` clean.
- Pydantic v2 models only in `adapters/` (gRPC/HTTP/Kafka boundaries). Domain and use cases
  use frozen dataclasses and `typing.Protocol` ports; adapters map between them.
- S2 policy engine: pure functions for verdicts; no network, no clock reads inside rule
  evaluation (pass time in). Any exception in evaluation returns BLOCK with a reason code.
- CEL via cel-python with a compile cache; never `eval`/`exec`.
- Tests: pytest + hypothesis for parsers and policy evaluation (property tests are required
  for SQL parsing with sqlglot and for PII masking).
