"""How long the parsers take. By hand: uv run python tests/bench/bench_libraries.py"""

import statistics
import time
from collections.abc import Callable
from functools import partial

import celpy
import sqlglot
from celpy.adapter import json_to_cel

USUAL_SQL = (
    "WITH a AS (SELECT id, name FROM public.users WHERE created_at > '2026-01-01' AND status IN "
    "('a','b')) SELECT a.id, o.total FROM a JOIN orders o ON o.user_id = a.id WHERE o.total > 100"
)
LARGE_SQL = " ".join(["SELECT", ",".join(f"c{i}+1 AS d{i}" for i in range(330)), "FROM t"])
FACTS = {
    "args": json_to_cel({"amount": 50, **{f"key{i}": "v" * 40 for i in range(40)}}),
    "tool": json_to_cel({"name": "tool_3"}),
    "agent": json_to_cel({"environment": "production"}),
}


def rule(number: int) -> str:
    return (
        f'tool.name == "tool_{number}" && has(args.amount) && args.amount > {number}'
        ' && agent.environment == "production"'
    )


def measure(name: str, work: Callable[[], object], repeats: int) -> None:
    work()
    times = []
    for _ in range(repeats):
        started = time.perf_counter()
        work()
        times.append((time.perf_counter() - started) * 1000)
    times.sort()
    print(f"{name:40} median {statistics.median(times):7.2f} ms   slowest {times[-1]:7.2f} ms")


def parse_sql(sql: str) -> None:
    for dialect in ("postgres", "mysql"):
        sqlglot.parse(sql, read=dialect)


def parse_rules(environment: celpy.Environment, rules: list[str]) -> None:
    for text in rules:
        environment.compile(text)


def run_rules(programs: list[celpy.Runner]) -> None:
    for program in programs:
        program.evaluate(FACTS)


def main() -> None:
    environment = celpy.Environment(runner_class=celpy.InterpretedRunner)
    measure("SQL, 200 characters, both dialects", partial(parse_sql, USUAL_SQL), 300)
    measure("SQL, 2,000 tokens, both dialects", partial(parse_sql, LARGE_SQL), 40)
    for count in (20, 500):
        rules = [rule(number) for number in range(count)]
        programs = [environment.program(environment.compile(text)) for text in rules]
        measure(f"CEL, parse {count} rules", partial(parse_rules, environment, rules), 5)
        measure(f"CEL, cel-python runs {count} rules", partial(run_rules, programs), 10)


if __name__ == "__main__":
    main()
