import asyncio
import gc
import logging
import time
from collections.abc import Callable
from itertools import pairwise
from typing import Any

import pytest

from policy_engine.application.ports.use_cases.evaluate_call import (
    EvaluationRequest,
    EvaluationResult,
)
from policy_engine.application.use_cases import evaluate_call as use_case_module
from policy_engine.application.use_cases.evaluate_call import EvaluateCallUseCase
from policy_engine.domain.entities.policy_definition import PolicyDefinition
from policy_engine.domain.enums.verdict import Verdict
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.services.cel_rule import CelRule
from tests.builders.call import evaluation_request, tool_call
from tests.builders.policy import policy_definition, rule_definition
from tests.fakes.repositories.in_memory_compiled_policy_repository import (
    InMemoryCompiledPolicyRepository,
)
from tests.fakes.services.fake_bundle_codec import FakeBundleCodec
from tests.fakes.services.fixed_stopwatch import FixedStopwatch

MAX_BUILDS = 20
WORKSPACE_B = "33333333-3333-4333-8333-333333333333"
OTHER_VERSION = "44444444-4444-4444-8444-444444444444"

# The parser sets itself up on first use, which must not eat a test's 40 ms.
CelRule.build("true")

type Call = asyncio.Task[EvaluationResult]


class Engine:
    def __init__(self) -> None:
        self.repository = InMemoryCompiledPolicyRepository()
        self._use_case = EvaluateCallUseCase(policies=self.repository, codec=FakeBundleCodec())

    def call(self, request: EvaluationRequest) -> Call:
        return asyncio.create_task(self._use_case.execute(request, FixedStopwatch()))

    async def answer_and_count(
        self, request: EvaluationRequest, compiled: list[str]
    ) -> tuple[EvaluationResult, int]:
        """Also gives how many rules were compiled between sending the call and its answer."""
        before = len(compiled)

        async def answer() -> tuple[EvaluationResult, int]:
            result = await self._use_case.execute(request, FixedStopwatch())
            return result, len(compiled) - before

        return await asyncio.create_task(answer())


def watch_builds(monkeypatch: pytest.MonkeyPatch, *, seconds_per_rule: float = 0.0) -> list[str]:
    """Records every expression that is compiled, and can make compiling slow."""
    compiled: list[str] = []
    build = CelRule.build

    def watched(_cls: type[CelRule], expression: str) -> CelRule:
        compiled.append(expression)
        time.sleep(seconds_per_rule)
        return build(expression)

    monkeypatch.setattr(CelRule, "build", classmethod(watched))
    return compiled


@pytest.fixture
def patient(monkeypatch: pytest.MonkeyPatch) -> None:
    """For tests about sharing builds: turns and pauses may outlast the 40 ms of a call."""
    monkeypatch.setattr(use_case_module, "TIME_BUDGET_MS", 5_000.0)


async def until(condition: Callable[[], bool]) -> None:
    async with asyncio.timeout(5):
        while not condition():
            await asyncio.sleep(0)


async def code_of(call: Call) -> ErrorCode:
    with pytest.raises(DomainError) as caught:
        await call
    return caught.value.code


def rules_policy(count: int, *, version: str = OTHER_VERSION) -> PolicyDefinition:
    """One rule per tool name: it blocks the tool `tool-<number>`."""
    rules = (
        rule_definition(key=f"rule-{number}", expression=f'tool.name == "tool-{number}"')
        for number in range(count)
    )
    return policy_definition(*rules, policy_version_id=version)


def distinct_builds(count: int, rules: int) -> list[PolicyDefinition]:
    return [rules_policy(rules, version=f"version-{number}") for number in range(count)]


def broken_policy(count: int) -> PolicyDefinition:
    good = rules_policy(count).rules
    return policy_definition(*good, rule_definition(key="broken", expression="args.a >"))


def test_gives_way_to_other_work_between_two_rules(monkeypatch: pytest.MonkeyPatch) -> None:
    compiled = watch_builds(monkeypatch)
    seen: list[int] = []

    async def scenario() -> None:
        engine = Engine()
        call = engine.call(evaluation_request(rules_policy(20)))
        while not engine.repository.puts:
            seen.append(len(compiled))
            await asyncio.sleep(0)
        await asyncio.gather(call, return_exceptions=True)

    asyncio.run(scenario())

    assert any(0 < count < 20 for count in seen)


def test_compiles_one_rule_at_a_time_across_running_builds(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    compiled = watch_builds(monkeypatch)
    seen = [0]

    async def scenario() -> None:
        engine = Engine()
        calls = [engine.call(evaluation_request(policy)) for policy in distinct_builds(3, 5)]
        while len(engine.repository.puts) < 3:
            await asyncio.sleep(0)
            seen.append(len(compiled))
        await asyncio.gather(*calls, return_exceptions=True)

    asyncio.run(scenario())

    assert seen[-1] == 15
    assert max(after - before for before, after in pairwise(seen)) == 1


def test_answers_a_loaded_policy_while_builds_are_running(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    compiled = watch_builds(monkeypatch, seconds_per_rule=0.003)
    known = rules_policy(1, version="known")

    async def scenario() -> None:
        engine = Engine()
        await engine.call(evaluation_request(known))
        builds = [engine.call(evaluation_request(policy)) for policy in distinct_builds(5, 4)]
        await until(lambda: len(compiled) > 1)

        result, compiled_meanwhile = await engine.answer_and_count(
            evaluation_request(known, bundle=b""), compiled
        )

        puts_at_answer = len(engine.repository.puts)
        # Ends the builds before anything can fail, so no lost error reaches a later test.
        await asyncio.gather(*builds, return_exceptions=True)

        assert result.decision.verdict == Verdict.ALLOW
        assert compiled_meanwhile <= 1
        assert puts_at_answer == 1

    asyncio.run(scenario())


@pytest.mark.parametrize(
    ("caller_waits_ms", "seconds_per_rule"),
    [(None, 0.008), (5.0, 0.002)],
    ids=["own-budget", "caller-deadline"],
)
def test_answers_when_the_time_ends_and_finishes_the_build(
    monkeypatch: pytest.MonkeyPatch, caller_waits_ms: float | None, seconds_per_rule: float
) -> None:
    compiled = watch_builds(monkeypatch, seconds_per_rule=seconds_per_rule)
    policy = rules_policy(10)

    async def scenario() -> None:
        engine = Engine()
        request = evaluation_request(policy, caller_waits_ms=caller_waits_ms)

        assert await code_of(engine.call(request)) == ErrorCode.DEPENDENCY_UNAVAILABLE
        assert engine.repository.puts == []
        assert len(compiled) < 10

        await until(lambda: bool(engine.repository.puts))
        next_call = evaluation_request(policy, bundle=b"", call=tool_call(tool_name="tool-9"))
        result = await engine.call(next_call)
        assert result.decision.verdict == Verdict.BLOCK
        assert len(compiled) == 10

    asyncio.run(scenario())


def test_finishes_the_build_when_the_caller_is_cancelled(monkeypatch: pytest.MonkeyPatch) -> None:
    compiled = watch_builds(monkeypatch)
    policy = rules_policy(10)

    async def scenario() -> None:
        engine = Engine()
        call = engine.call(evaluation_request(policy))
        await until(lambda: bool(compiled))

        call.cancel()
        with pytest.raises(asyncio.CancelledError):
            await call
        assert engine.repository.puts == []

        await until(lambda: bool(engine.repository.puts))
        result = await engine.call(evaluation_request(policy, bundle=b""))
        assert result.decision.verdict == Verdict.ALLOW
        assert len(compiled) == 10

    asyncio.run(scenario())


@pytest.mark.usefixtures("patient")
def test_calls_that_arrive_during_a_build_wait_for_it_and_get_their_own_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    compiled = watch_builds(monkeypatch, seconds_per_rule=0.001)
    policy = rules_policy(5)

    async def scenario() -> list[EvaluationResult]:
        engine = Engine()
        first = engine.call(evaluation_request(policy, call=tool_call(tool_name="tool-0")))
        await until(lambda: bool(compiled))
        without_bundle = engine.call(
            evaluation_request(policy, bundle=b"", call=tool_call(tool_name="tool-4"))
        )
        with_bundle = engine.call(evaluation_request(policy))
        results = list(await asyncio.gather(first, without_bundle, with_bundle))
        assert len(engine.repository.puts) == 1
        return results

    results = asyncio.run(scenario())

    assert [result.decision.deciding_rule_key for result in results] == ["rule-0", "rule-4", ""]
    assert len(compiled) == len(set(compiled)) == 5


@pytest.mark.usefixtures("patient")
@pytest.mark.parametrize(
    ("workspace_id", "policy_version_id", "code"),
    [
        (WORKSPACE_B, None, ErrorCode.POLICY_VERSION_UNKNOWN),
        (None, "55555555-5555-4555-8555-555555555555", ErrorCode.VALIDATION_FAILED),
    ],
    ids=["other-workspace", "other-version"],
)
def test_a_running_build_answers_only_its_own_workspace_and_version(
    monkeypatch: pytest.MonkeyPatch,
    workspace_id: str | None,
    policy_version_id: str | None,
    code: ErrorCode,
) -> None:
    compiled = watch_builds(monkeypatch, seconds_per_rule=0.001)
    policy = rules_policy(5)

    async def scenario() -> None:
        engine = Engine()
        first = engine.call(evaluation_request(policy))
        await until(lambda: bool(compiled))
        other = evaluation_request(
            policy,
            bundle=b"",
            workspace_id=workspace_id,
            policy_version_id=policy_version_id,
        )

        assert await code_of(engine.call(other)) == code
        await first

    asyncio.run(scenario())


@pytest.mark.usefixtures("patient")
def test_a_failed_build_refuses_every_waiting_call_and_keeps_nothing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    compiled = watch_builds(monkeypatch)
    policy = broken_policy(5)

    async def scenario() -> None:
        engine = Engine()
        first = engine.call(evaluation_request(policy))
        await until(lambda: bool(compiled))
        waiting = [first, engine.call(evaluation_request(policy, bundle=b""))]
        waiting.append(engine.call(evaluation_request(policy)))

        for call in waiting:
            assert await code_of(call) == ErrorCode.VALIDATION_FAILED
        assert len(compiled) == 6
        assert engine.repository.puts == []

        later = engine.call(evaluation_request(policy, bundle=b""))
        assert await code_of(later) == ErrorCode.POLICY_VERSION_UNKNOWN
        again = engine.call(evaluation_request(policy))
        assert await code_of(again) == ErrorCode.VALIDATION_FAILED

    asyncio.run(scenario())


@pytest.mark.parametrize("caller_count", [1, 3], ids=["one-caller", "three-callers"])
def test_a_failed_build_without_callers_logs_nothing(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, caller_count: int
) -> None:
    compiled = watch_builds(monkeypatch)
    policy = broken_policy(5)
    unhandled: list[dict[str, Any]] = []

    async def scenario() -> None:
        asyncio.get_running_loop().set_exception_handler(lambda _, found: unhandled.append(found))
        engine = Engine()
        calls = [engine.call(evaluation_request(policy)) for _ in range(caller_count)]
        await until(lambda: bool(compiled))
        for call in calls:
            call.cancel()
        await asyncio.gather(*calls, return_exceptions=True)
        calls.clear()

        await until(lambda: len(asyncio.all_tasks()) == 1)
        # asyncio reports a lost exception only when its task is collected.
        gc.collect()
        await asyncio.sleep(0)
        assert len(compiled) == 6
        assert engine.repository.puts == []

    with caplog.at_level(logging.DEBUG, logger="asyncio"):
        asyncio.run(scenario())
        gc.collect()

    assert unhandled == []
    assert [record for record in caplog.records if record.levelno >= logging.WARNING] == []


def distinct_policies(count: int) -> list[PolicyDefinition]:
    return [rules_policy(2, version=f"version-{number}") for number in range(count)]


@pytest.mark.parametrize("callers_leave", [False, True], ids=["waiting", "gone"])
def test_refuses_a_21st_build_without_starting_it(
    monkeypatch: pytest.MonkeyPatch, callers_leave: bool
) -> None:
    compiled = watch_builds(monkeypatch)
    *running, extra = distinct_policies(MAX_BUILDS + 1)

    async def scenario() -> None:
        engine = Engine()
        calls = [engine.call(evaluation_request(policy)) for policy in running]
        await asyncio.sleep(0)
        if callers_leave:
            for call in calls:
                call.cancel()

        refused = engine.call(evaluation_request(extra))
        assert await code_of(refused) == ErrorCode.DEPENDENCY_UNAVAILABLE
        await asyncio.gather(*calls, return_exceptions=True)
        await until(lambda: len(asyncio.all_tasks()) == 1)
        assert len(engine.repository.puts) == MAX_BUILDS
        assert len(compiled) == 2 * MAX_BUILDS

        # A finished build frees its place.
        result = await engine.call(evaluation_request(extra))
        assert result.decision.verdict == Verdict.ALLOW

    asyncio.run(scenario())


@pytest.mark.usefixtures("patient")
def test_a_call_can_join_a_running_build_when_20_are_running() -> None:
    policies = distinct_policies(MAX_BUILDS)

    async def scenario() -> None:
        engine = Engine()
        calls = [engine.call(evaluation_request(policy)) for policy in policies]
        calls.append(engine.call(evaluation_request(policies[-1], bundle=b"")))

        results = await asyncio.gather(*calls)

        assert len(results) == MAX_BUILDS + 1
        assert len(engine.repository.puts) == MAX_BUILDS

    asyncio.run(scenario())


def test_a_failed_build_frees_its_place() -> None:
    async def scenario() -> None:
        engine = Engine()
        for number in range(MAX_BUILDS + 1):
            broken = policy_definition(
                rule_definition(expression="args.a >"), policy_version_id=f"version-{number}"
            )
            call = engine.call(evaluation_request(broken))
            assert await code_of(call) == ErrorCode.VALIDATION_FAILED

        await engine.call(evaluation_request(rules_policy(2)))

    asyncio.run(scenario())
