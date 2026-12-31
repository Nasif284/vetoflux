"""The gate of spec §9.2. By hand: uv run python tests/bench/bench_cel_rules.py"""

import statistics
import time
from collections.abc import Callable
from contextlib import suppress
from functools import partial

from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.value_objects.json_document import JsonValue
from policy_engine.domain.value_objects.masked_text import MaskedText

SQL = (
    "WITH a AS (SELECT id, name FROM public.users WHERE created_at > '2026-01-01' AND status IN "
    "('a','b')) SELECT a.id, o.total FROM a JOIN orders o ON o.user_id = a.id WHERE o.total > 100"
)
ITEMS: list[JsonValue] = list(range(1000))
FACTS: CallFacts = {
    "args": {
        "amount": 50,
        "query": MaskedText(SQL, SQL),
        "items": ITEMS,
        **{f"key{i}": "v" * 40 for i in range(40)},
    },
    "tool": {"name": "tool_3", "sends_external": True},
    "agent": {"environment": "production"},
}
SHAPES: dict[str, Callable[[int], str]] = {
    "usual rule": lambda i: (
        f'tool.name == "tool_{i}" && has(args.amount) && args.amount > {i}'
        ' && agent.environment == "production"'
    ),
    "every part runs": lambda i: (
        f"tool.sends_external && has(args.amount) && args.amount > {i - 1000}"
        ' && agent.environment == "production"'
    ),
    "every part fails": lambda i: f"args.missing > {i} && args.other > {i}",
    "SQL": lambda i: f'has(args.query) && sql.statement(args.query) == "delete" && {i} > 0',
    "macro, 1,000 items": lambda i: f"args.items.all(x, x >= 0 && x < {i + 1000})",
}


def run_rules(rules: list[CelRule]) -> None:
    sql = SqlGuard()
    for rule in rules:
        with suppress(EvaluationFailed):
            rule.is_match(FACTS, sql)


def milliseconds(work: Callable[[], object], repeats: int) -> tuple[float, float]:
    times = []
    for _ in range(repeats):
        started = time.perf_counter()
        work()
        times.append((time.perf_counter() - started) * 1000)
    return statistics.median(times), max(times)


def main() -> None:
    for name, shape in SHAPES.items():
        for count in (20, 500):
            started = time.perf_counter()
            rules = [CelRule.build(shape(i)) for i in range(count)]
            built = (time.perf_counter() - started) * 1000
            median, slowest = milliseconds(partial(run_rules, rules), 10)
            print(
                f"{name:20} {count:3} rules   build {built:6.0f} ms"
                f"   run: median {median:7.2f} ms, slowest {slowest:7.2f} ms"
            )


if __name__ == "__main__":
    main()
