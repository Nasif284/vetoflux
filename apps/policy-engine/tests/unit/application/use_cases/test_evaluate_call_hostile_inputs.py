import asyncio
import contextlib
import json
import time
from collections.abc import Callable

import pytest

from policy_engine.application.use_cases.evaluate_call import EvaluateCallUseCase
from policy_engine.domain.entities.decision import Decision
from policy_engine.domain.enums.verdict import Verdict
from policy_engine.domain.errors.domain_error import DomainError
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import read_sql
from tests.builders.call import evaluation_request, tool_call
from tests.builders.policy import policy_definition, rule_definition
from tests.fakes.repositories.in_memory_compiled_policy_repository import (
    InMemoryCompiledPolicyRepository,
)
from tests.fakes.services.fake_bundle_codec import FakeBundleCodec
from tests.fakes.services.fixed_stopwatch import FixedStopwatch

ARGUMENT_BYTES = 64 * 1024

# The libraries set themselves up on first use, which is not what is measured here.
CelRule.build("true")
read_sql("SELECT 1")


def filled(unit: str) -> bytes:
    """One text argument made of the unit, as large as the arguments may be."""
    count = (ARGUMENT_BYTES - len('{"a":""}')) // len(unit.encode())
    return f'{{"a":"{unit * count}"}}'.encode()


def values_found_one_after_the_other() -> bytes:
    # Each number is only found once the one before it is gone, so the text is read many times.
    chain = "".join(f"+1234567890{digit % 10}" for digit in range(12))
    slow = "+1" + " 2" * 7 + "3" * 8 + ","
    return json.dumps({"a": (chain + "," + slow * 4_000)[: ARGUMENT_BYTES - 20]}).encode()


def small_objects() -> bytes:
    # The object, the list and each comma count one: 5,000 values.
    return b'{"a":[' + b",".join([b"{}"] * 4_998) + b"]}"


def decided(expression: str, arguments_json: bytes) -> Decision:
    """Loads the policy first, then measures one call. The clock is stopped: all work is done."""
    policy = policy_definition(rule_definition(expression=expression))
    repository = InMemoryCompiledPolicyRepository()
    use_case = EvaluateCallUseCase(policies=repository, codec=FakeBundleCodec())

    async def execute() -> Decision:
        # Building may take longer than the budget of a call. It goes on anyway.
        with contextlib.suppress(DomainError):
            await use_case.execute(evaluation_request(policy), FixedStopwatch())
        async with asyncio.timeout(10):
            while not repository.puts:
                await asyncio.sleep(0)
        call = tool_call(arguments_json=arguments_json)
        request = evaluation_request(policy, call=call, bundle=b"")
        started = time.perf_counter()
        try:
            return (await use_case.execute(request, FixedStopwatch())).decision
        finally:
            assert time.perf_counter() - started < 1

    return asyncio.run(execute())


@pytest.mark.parametrize(
    "arguments_json",
    [
        lambda: filled("4111-1111-"),
        lambda: filled("\uff14\uff11\uff11\uff11-"),
        lambda: filled("a@a."),
        small_objects,
        values_found_one_after_the_other,
    ],
    ids=[
        "digit-groups",
        "full-width-digits",
        "dotted-addresses",
        "small-objects",
        "one-after-the-other",
    ],
)
def test_every_hostile_argument_ends_within_a_second(arguments_json: Callable[[], bytes]) -> None:
    # Refusing is as good an end as a verdict.
    try:
        decided('has(args.a) && args.a == "x"', arguments_json())
    except DomainError:
        pass


def sql_of_500_tokens(column: str) -> str:
    return "SELECT " + ",".join([column] * 250)


@pytest.mark.parametrize("texts", [1, 4], ids=["one-text", "four-texts"])
def test_every_largest_sql_text_ends_within_a_second(texts: int) -> None:
    arguments = {f"q{number}": sql_of_500_tokens(f"c{number}") for number in range(texts)}
    expression = " && ".join(
        f'sql.statement(args.q{number}) == "select"' for number in range(texts)
    )

    decision = decided(expression, json.dumps(arguments).encode())

    # Blocked by the rule itself, so every text was really read.
    assert [match.has_failed for match in decision.matched_rules] == [False]


def test_the_longest_macro_ends_within_a_second() -> None:
    body = " && ".join(["i > 0"] * 60)
    arguments = json.dumps({"l": list(range(1, 201))}).encode()

    decision = decided(f"args.l.all(i, {body})", arguments)

    assert decision.verdict == Verdict.BLOCK
    assert [match.has_failed for match in decision.matched_rules] == [False]


@pytest.mark.parametrize(
    ("expression", "arguments"),
    [
        (
            "args.a.exists(i, " + " || ".join(["i in args.b"] * 60) + ")",
            {"a": [f"a{i}" for i in range(200)], "b": [f"b{i}" for i in range(4_700)]},
        ),
        (
            "args.a.all(i, " + " && ".join(["args.b == args.c"] * 50) + ")",
            {"a": list(range(200)), "b": list(range(2_300)), "c": list(range(2_300))},
        ),
        (
            "args.a.exists(i, " + " || ".join(["args.b.contains(args.c)"] * 40) + ")",
            {"a": list(range(200)), "b": "a" * 29_000, "c": "a" * 49 + "b" + "a" * 49},
        ),
    ],
    ids=["in", "equal-lists", "contains"],
)
def test_a_rule_that_needs_too_much_work_fails_soon(
    expression: str, arguments: dict[str, object]
) -> None:
    decision = decided(expression, json.dumps(arguments).encode())

    assert decision.verdict == Verdict.BLOCK
    assert [match.has_failed for match in decision.matched_rules] == [True]


def test_a_rule_may_compare_two_lists_of_200_items() -> None:
    arguments = {"a": list(range(200)), "b": list(range(200, 400))}

    decision = decided("args.a.exists(i, i in args.b)", json.dumps(arguments).encode())

    assert decision.verdict == Verdict.ALLOW


def test_a_rule_may_search_the_largest_text_for_many_words() -> None:
    expression = " || ".join(f'args.a.contains("word-{number}")' for number in range(50))

    decision = decided(expression, filled("harmless text "))

    assert decision.verdict == Verdict.ALLOW


@pytest.mark.parametrize("unit", ["(", "[", "!", "1,"], ids=["round", "square", "not", "commas"])
def test_every_hostile_expression_ends_within_a_second(unit: str) -> None:
    expression = (unit * 4096)[:4096]
    started = time.perf_counter()

    with pytest.raises(RuleRefused):
        CelRule.build(expression)

    assert time.perf_counter() - started < 1
