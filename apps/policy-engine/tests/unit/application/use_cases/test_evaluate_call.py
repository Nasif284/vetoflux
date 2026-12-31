import asyncio
from collections.abc import Callable
from itertools import product
from typing import NoReturn

import pytest

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.evaluate_call import (
    EvaluateCall,
    EvaluationRequest,
    EvaluationResult,
)
from policy_engine.application.use_cases import evaluate_call as use_case_module
from policy_engine.application.use_cases.evaluate_call import EvaluateCallUseCase
from policy_engine.domain.entities.compiled_policy import CompiledPolicy
from policy_engine.domain.entities.decision import Decision
from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.entities.tool_call import Session, ToolCall, ToolLabels
from policy_engine.domain.enums.decision_reason import DecisionReason
from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.verdict import Verdict
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.rule_compiler import compile_rule
from policy_engine.domain.services.sql_guard import SqlGuard, read_sql
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from policy_engine.domain.value_objects.detection import Detection
from policy_engine.domain.value_objects.json_document import JsonDocument
from tests.builders.call import NO_LABELS, evaluation_request, tool_call
from tests.builders.policy import policy_definition, rule_definition
from tests.fakes.repositories.in_memory_compiled_policy_repository import (
    InMemoryCompiledPolicyRepository,
)
from tests.fakes.services.fake_bundle_codec import FakeBundleCodec
from tests.fakes.services.fixed_stopwatch import FixedStopwatch

MAX_BUNDLE = 262_144
WORKSPACE_B = "33333333-3333-4333-8333-333333333333"
OTHER_VERSION = "44444444-4444-4444-8444-444444444444"
SENDING = ToolLabels(
    reads_private=False,
    reads_untrusted=False,
    sends_external=True,
    writes_data=False,
    can_receive_pii=False,
)
DECIDING = [RuleAction.BLOCK, RuleAction.REQUIRE_APPROVAL, RuleAction.ALLOW]

# The libraries set themselves up on first use, which must not eat a test's 40 ms.
CelRule.build("true")
read_sql("SELECT 1")


def run(
    request: EvaluationRequest,
    repository: InMemoryCompiledPolicyRepository,
    codec: FakeBundleCodec | None = None,
    stopwatch: Stopwatch | None = None,
) -> EvaluationResult:
    use_case: EvaluateCall = EvaluateCallUseCase(
        policies=repository, codec=codec or FakeBundleCodec()
    )

    async def execute() -> EvaluationResult:
        try:
            return await use_case.execute(request, stopwatch or FixedStopwatch())
        finally:
            # A build may outlive its call. It ends before the loop closes.
            for _ in range(10_000):
                if len(asyncio.all_tasks()) == 1:
                    break
                await asyncio.sleep(0)

    return asyncio.run(execute())


def loaded(policy: PolicyDefinition) -> InMemoryCompiledPolicyRepository:
    """A memory that already holds the policy, under the hash `evaluation_request` uses."""
    repository = InMemoryCompiledPolicyRepository()
    put_rules(repository, policy, tuple(compile_rule(rule) for rule in policy.rules))
    repository.puts.clear()
    return repository


def put_rules(
    repository: InMemoryCompiledPolicyRepository,
    policy: PolicyDefinition,
    rules: tuple[Rule, ...],
) -> None:
    repository.put(
        CompiledPolicy(
            workspace_id=policy.workspace_id,
            policy_version_id=policy.policy_version_id,
            policy_version_no=policy.policy_version_no,
            bundle_hash=BundleHash.of(FakeBundleCodec().encode(policy)),
            bundle_bytes=len(FakeBundleCodec().encode(policy)),
            rules=rules,
        )
    )


def decided(*rules: RuleDefinition, call: ToolCall | None = None) -> Decision:
    policy = policy_definition(*rules)
    request = evaluation_request(policy, call=call, bundle=b"")
    return run(request, loaded(policy)).decision


def outcome(decision: Decision) -> tuple[Verdict, DecisionReason, str]:
    return decision.verdict, decision.reason, decision.deciding_rule_key


def raised(
    request: EvaluationRequest,
    repository: InMemoryCompiledPolicyRepository,
    codec: FakeBundleCodec | None = None,
    stopwatch: Stopwatch | None = None,
) -> ErrorCode:
    with pytest.raises(DomainError) as caught:
        run(request, repository, codec, stopwatch)
    error: BaseException | None = caught.value
    while error is not None:
        assert "PLANTED" not in f"{error}{error!r}{vars(error)}"
        error = error.__cause__ or error.__context__
    return caught.value.code


class ScriptedCondition(CelRule):
    """A condition that does what a test says instead of running CEL."""

    action: Callable[[], bool]

    def is_match(self, facts: CallFacts, sql: SqlGuard) -> bool:
        return self.action()


def scripted_rule(key: str, action: Callable[[], bool]) -> Rule:
    condition = ScriptedCondition.build("true")
    object.__setattr__(condition, "action", action)
    return Rule(
        key=key,
        priority=10,
        condition=condition,
        action=RuleAction.BLOCK,
        approval_route="",
        agent_message="",
    )


def fail_with(error: BaseException) -> Callable[..., NoReturn]:
    def fail(*_args: object, **_kwargs: object) -> NoReturn:
        raise error

    return fail


# Answers


def test_allows_when_no_rule_matches_and_says_which_version_answered() -> None:
    policy = policy_definition(rule_definition(), policy_version_no=7)

    result = run(evaluation_request(policy, bundle=b""), loaded(policy))

    assert outcome(result.decision) == (Verdict.ALLOW, DecisionReason.NO_RULE_MATCHED, "")
    assert result.detections == ()
    assert result.policy_version_no == 7


def test_gives_the_route_and_message_of_the_deciding_rule() -> None:
    rule = rule_definition(
        key="approve",
        expression="true",
        action=RuleAction.REQUIRE_APPROVAL,
        approval_route="finance",
        agent_message="Ask finance.",
    )

    decision = decided(rule)

    assert outcome(decision) == (Verdict.REQUIRE_APPROVAL, DecisionReason.RULE, "approve")
    assert (decision.approval_route, decision.agent_message) == ("finance", "Ask finance.")


def test_runs_every_rule_and_does_not_stop_at_the_first_block() -> None:
    decision = decided(
        rule_definition(key="first", priority=1, expression="true"),
        rule_definition(key="broken", priority=2, expression="args.nothing > 1"),
        rule_definition(key="no-match", priority=3, expression="false"),
        rule_definition(key="logged", priority=4, expression="true", action=RuleAction.LOG_ONLY),
    )

    assert [(match.rule.key, match.has_failed) for match in decision.matched_rules] == [
        ("first", False),
        ("broken", True),
        ("logged", False),
    ]


@pytest.mark.parametrize(
    "error",
    [EvaluationFailed(), RuntimeError("boom"), RecursionError(), MemoryError()],
    ids=["evaluation-failed", "runtime", "recursion", "memory"],
)
def test_blocks_when_a_rule_raises_any_exception(error: Exception) -> None:
    policy = policy_definition()
    repository = InMemoryCompiledPolicyRepository()
    put_rules(repository, policy, (scripted_rule("broken", fail_with(error)),))

    decision = run(evaluation_request(policy, bundle=b""), repository).decision

    assert outcome(decision) == (Verdict.BLOCK, DecisionReason.RULE_FAILED, "broken")


@pytest.mark.parametrize(
    "arguments",
    [{}, {"amount": "5000"}, {"amount": None}, {"amount": True}, {"Amount": 5000}],
    ids=["missing", "text", "null", "boolean", "other-case"],
)
def test_blocks_when_the_argument_of_a_rule_is_missing_or_has_another_type(
    arguments: dict[str, object],
) -> None:
    rule = rule_definition(key="amount", expression="args.amount > 1000")

    decision = decided(rule, call=tool_call(arguments=arguments))

    assert outcome(decision) == (Verdict.BLOCK, DecisionReason.RULE_FAILED, "amount")


@pytest.mark.parametrize(
    ("arguments", "verdict"),
    [
        ({"query": "DELETE FROM users"}, Verdict.BLOCK),
        ({"query": "DELETE FROM users WHERE id = 1"}, Verdict.ALLOW),
        ({"query": "DELETE FROM users -- ask a@example.com"}, Verdict.BLOCK),
        ({"query": "DELETE FROM users WHERE email = 'a@example.com'"}, Verdict.ALLOW),
        # What looks like an email is a comment, so the WHERE never runs.
        ({"query": "DELETE FROM users --x@b.co WHERE id = 1"}, Verdict.BLOCK),
        ({"query": "SELECT * FROM users"}, Verdict.ALLOW),
        ({}, Verdict.ALLOW),
    ],
    ids=["no-where", "where", "email-no-where", "email-where", "comment", "select", "no-query"],
)
def test_blocks_a_delete_without_a_where(arguments: dict[str, object], verdict: Verdict) -> None:
    rule = rule_definition(
        key="sql-block-delete",
        expression=(
            'has(args.query) && sql.statement(args.query) == "delete" && !sql.has_where(args.query)'
        ),
    )

    assert decided(rule, call=tool_call(arguments=arguments)).verdict == verdict


@pytest.mark.parametrize(
    ("expression", "verdict"),
    [
        ('args.to == "PLANTED@example.com"', Verdict.BLOCK),
        ('args.to.endsWith("@example.com")', Verdict.BLOCK),
        ('args.to.contains("PLANTED")', Verdict.BLOCK),
        ('args.to == "[EMAIL_1]"', Verdict.ALLOW),
        ('pii.found && "EMAIL" in pii.kinds', Verdict.BLOCK),
    ],
    ids=["address", "domain", "part-of-address", "placeholder", "kind"],
)
def test_a_rule_reads_the_real_address(expression: str, verdict: Verdict) -> None:
    call = tool_call(arguments={"to": "PLANTED@example.com"})

    assert decided(rule_definition(expression=expression), call=call).verdict == verdict


@pytest.mark.parametrize(
    ("expression", "value"),
    [
        ('args.a.contains("evil.com")', "https://user:pw@evil.com/x"),
        ('args.a.startsWith("https://evil.com")', "https://evil.com@example.com/x"),
        ('args.a.contains("shutdown")', "echo -----BEGIN " + "PRIVATE KEY----- ; shutdown"),
        ('args.a == "4111 1111 1111 1111"', "4111 1111 1111 1111"),
        ("args.a == 4111111111111111", 4111111111111111),
        ("has(args.a) && size(args.a) > 12", "a@example.com"),
    ],
    ids=["login-in-url", "host-as-login", "private-key-header", "card", "card-number", "size"],
)
def test_personal_data_around_a_value_never_hides_it_from_a_rule(
    expression: str, value: object
) -> None:
    call = tool_call(arguments={"a": value})

    assert decided(rule_definition(expression=expression), call=call).verdict == Verdict.BLOCK


@pytest.mark.parametrize(
    ("expression", "tainted", "verdict"),
    [
        ("false", False, Verdict.ALLOW),
        ("true", False, Verdict.BLOCK),
        ("false", True, Verdict.BLOCK),
    ],
    ids=["allowed", "blocked", "tainted"],
)
def test_gives_the_detections_whatever_the_verdict(
    expression: str, tainted: bool, verdict: Verdict
) -> None:
    policy = policy_definition(rule_definition(expression=expression))
    call = tool_call(
        arguments={"to": "a@example.com"},
        labels=SENDING if tainted else NO_LABELS,
        read_private=tainted,
        read_untrusted=tainted,
    )

    result = run(evaluation_request(policy, call=call, bundle=b""), loaded(policy))

    assert result.decision.verdict == verdict
    assert result.detections == (
        Detection(DetectionKind.EMAIL, "/to", DetectionTarget.STRING, 0, 13),
    )


def test_model_fields_are_empty_on_a_tool_call_so_a_model_rule_never_matches() -> None:
    decision = decided(
        rule_definition(key="provider", expression='model.provider == "openai"'),
        rule_definition(key="name", expression='model.name.startsWith("gpt")'),
        rule_definition(key="cost", expression="cost.estimate_usd > 0"),
        rule_definition(key="kind", expression='call.kind == "model"'),
    )

    assert decision.verdict == Verdict.ALLOW
    assert decision.matched_rules == ()


def test_gives_the_same_answer_1000_times_for_the_same_input() -> None:
    policy = policy_definition(
        rule_definition(
            key="route", expression="true", action=RuleAction.REQUIRE_APPROVAL, approval_route="ops"
        ),
        rule_definition(key="logged", expression="args.missing > 1", action=RuleAction.LOG_ONLY),
        rule_definition(key="email", expression='"EMAIL" in pii.kinds'),
    )
    call = tool_call(arguments={"to": "a@example.com", "cc": "b@example.com"})
    request = evaluation_request(policy, call=call, bundle=b"")
    use_case = EvaluateCallUseCase(policies=loaded(policy), codec=FakeBundleCodec())

    async def answers() -> list[EvaluationResult]:
        return [await use_case.execute(request, FixedStopwatch()) for _ in range(1_000)]

    results = asyncio.run(answers())

    assert results.count(results[0]) == 1_000


# Taint


@pytest.mark.parametrize(
    ("sends_external", "read_private", "read_untrusted"),
    [(None, None, None), (None, True, True), (True, None, True), (True, True, None)],
    ids=["all-unset", "label", "read-private", "read-untrusted"],
)
def test_blocks_when_the_flags_or_the_labels_are_unset(
    sends_external: bool | None, read_private: bool | None, read_untrusted: bool | None
) -> None:
    labels = ToolLabels.from_request(
        reads_private=False,
        reads_untrusted=False,
        sends_external=sends_external,
        writes_data=False,
        can_receive_pii=False,
    )
    session = Session.from_request(
        session_id="", read_private=read_private, read_untrusted=read_untrusted
    )
    call = tool_call(
        labels=labels,
        session_id=session.id,
        read_private=session.read_private,
        read_untrusted=session.read_untrusted,
    )

    decision = decided(call=call)

    assert outcome(decision) == (
        Verdict.BLOCK,
        DecisionReason.TAINTED_SEND,
        "builtin:tainted-send",
    )


@pytest.mark.parametrize(
    ("read_private", "read_untrusted"),
    [(True, False), (False, True)],
    ids=["private", "untrusted"],
)
def test_does_not_block_with_only_one_of_the_two_flags(
    read_private: bool, read_untrusted: bool
) -> None:
    call = tool_call(labels=SENDING, read_private=read_private, read_untrusted=read_untrusted)

    assert decided(call=call).verdict == Verdict.ALLOW


def test_a_rule_can_block_with_only_read_untrusted_set() -> None:
    rule = rule_definition(expression="session.read_untrusted && tool.sends_external")
    call = tool_call(labels=SENDING, read_untrusted=True)

    decision = decided(rule, call=call)

    assert outcome(decision) == (Verdict.BLOCK, DecisionReason.RULE, "block-refunds")


def test_an_allow_rule_cannot_lift_the_built_in_block() -> None:
    rule = rule_definition(expression="true", action=RuleAction.ALLOW)
    call = tool_call(labels=SENDING, read_private=True, read_untrusted=True)

    decision = decided(rule, call=call)

    assert decision.verdict == Verdict.BLOCK
    assert decision.reason == DecisionReason.TAINTED_SEND
    # The rules still run, so the audit record is complete.
    assert [match.rule.key for match in decision.matched_rules] == ["block-refunds"]


# Actions


@pytest.mark.parametrize(("first", "second"), list(product(DECIDING, repeat=2)))
def test_strictest_action_wins(first: RuleAction, second: RuleAction) -> None:
    rules = [
        rule_definition(
            key=key,
            expression="true",
            action=action,
            approval_route="ops" if action is RuleAction.REQUIRE_APPROVAL else "",
        )
        for key, action in (("aa", first), ("bb", second))
    ]
    strictest = min(first, second, key=DECIDING.index)

    assert decided(*rules).verdict == Verdict(strictest.value)


@pytest.mark.parametrize("expression", ["true", "args.missing > 1"], ids=["matches", "fails"])
def test_log_only_is_recorded_never_changes_the_verdict_and_does_not_block_when_it_fails(
    expression: str,
) -> None:
    rule = rule_definition(expression=expression, action=RuleAction.LOG_ONLY)

    decision = decided(rule)

    assert outcome(decision) == (Verdict.ALLOW, DecisionReason.NO_RULE_MATCHED, "")
    assert [match.rule.key for match in decision.matched_rules] == ["block-refunds"]


# Finding and loading the policy


@pytest.mark.parametrize("is_loaded", [False, True], ids=["not-loaded", "loaded"])
@pytest.mark.parametrize("has_bundle", [False, True], ids=["no-bundle", "bundle"])
def test_refuses_an_empty_policy_version_and_never_answers_allow_without_a_policy(
    has_bundle: bool, is_loaded: bool
) -> None:
    policy = policy_definition(policy_version_id="")
    repository = loaded(policy) if is_loaded else InMemoryCompiledPolicyRepository()
    request = evaluation_request(policy, bundle=None if has_bundle else b"")

    assert raised(request, repository) == ErrorCode.VALIDATION_FAILED
    assert repository.puts == []


def test_answers_not_found_for_an_unknown_hash_and_evaluates_when_the_bundle_comes() -> None:
    policy = policy_definition(rule_definition(expression="true"))
    repository = InMemoryCompiledPolicyRepository()
    without = evaluation_request(policy, bundle=b"")

    assert raised(without, repository) == ErrorCode.POLICY_VERSION_UNKNOWN
    with_bundle = run(evaluation_request(policy), repository)
    again = run(without, repository)

    assert outcome(with_bundle.decision) == (Verdict.BLOCK, DecisionReason.RULE, "block-refunds")
    assert again.policy_version_no == with_bundle.policy_version_no == 3
    assert again.decision.verdict == Verdict.BLOCK
    [put] = repository.puts
    assert (put.workspace_id, put.policy_version_id, put.policy_version_no, put.bundle_hash) == (
        policy.workspace_id,
        policy.policy_version_id,
        3,
        without.bundle_hash,
    )
    assert [rule.key for rule in put.rules] == ["block-refunds"]


def test_an_unknown_policy_is_answered_before_the_arguments_are_read() -> None:
    request = evaluation_request(call=tool_call(arguments_json=b"PLANTED"), bundle=b"")

    code = raised(request, InMemoryCompiledPolicyRepository())

    assert code == ErrorCode.POLICY_VERSION_UNKNOWN


@pytest.mark.parametrize("bundle", [None, b"PLANTED"], ids=["its-bundle", "garbage"])
def test_uses_the_loaded_policy_without_touching_the_codec(bundle: bytes | None) -> None:
    policy = policy_definition(rule_definition(expression="true"))
    repository = loaded(policy)
    codec = FakeBundleCodec()
    request = evaluation_request(
        policy,
        bundle=bundle,
        bundle_hash=evaluation_request(policy).bundle_hash,
    )

    result = run(request, repository, codec)

    assert result.decision.verdict == Verdict.BLOCK
    assert (codec.decoded, repository.puts) == ([], [])


def test_refuses_a_loaded_policy_of_another_version() -> None:
    policy = policy_definition()
    request = evaluation_request(policy, bundle=b"", policy_version_id=OTHER_VERSION)

    assert raised(request, loaded(policy)) == ErrorCode.VALIDATION_FAILED


@pytest.mark.parametrize(
    ("has_bundle", "code"),
    [(False, ErrorCode.POLICY_VERSION_UNKNOWN), (True, ErrorCode.VALIDATION_FAILED)],
    ids=["no-bundle", "bundle-of-a"],
)
def test_never_uses_the_cached_policy_of_workspace_a_for_workspace_b_even_with_the_same_hash(
    has_bundle: bool, code: ErrorCode
) -> None:
    policy = policy_definition()
    repository = loaded(policy)
    request = evaluation_request(
        policy, workspace_id=WORKSPACE_B, bundle=None if has_bundle else b""
    )

    assert raised(request, repository) == code
    assert repository.puts == []


def planted_policy(*rules: RuleDefinition) -> PolicyDefinition:
    good = rule_definition(key="good", expression='tool.name == "PLANTED"')
    return policy_definition(good, *rules)


REFUSED_REQUESTS: dict[str, EvaluationRequest] = {
    "hash": evaluation_request(planted_policy(), bundle_hash=BundleHash.of(b"other")),
    "unreadable": evaluation_request(bundle=b"PLANTED"),
    "workspace": evaluation_request(planted_policy(), workspace_id=WORKSPACE_B),
    "version": evaluation_request(planted_policy(), policy_version_id=OTHER_VERSION),
    "disabled-rule": evaluation_request(
        planted_policy(rule_definition(key="off", is_enabled=False))
    ),
    "duplicate-key": evaluation_request(planted_policy(rule_definition(key="good"))),
    "501-rules": evaluation_request(
        policy_definition(*(rule_definition(key=f"rule-{number}") for number in range(501)))
    ),
}


@pytest.mark.parametrize("request_", REFUSED_REQUESTS.values(), ids=REFUSED_REQUESTS.keys())
def test_refuses_a_bundle_whose_hash_workspace_or_version_differs_from_the_request(
    request_: EvaluationRequest,
) -> None:
    repository = InMemoryCompiledPolicyRepository()

    assert raised(request_, repository) == ErrorCode.VALIDATION_FAILED
    assert repository.puts == []


@pytest.mark.parametrize(
    "broken",
    [
        rule_definition(key="broken", expression='"PLANTED" =='),
        rule_definition(key="broken", expression='tool.nme == "PLANTED"'),
        rule_definition(key="BAD KEY", agent_message="PLANTED"),
        rule_definition(key="broken", action=None),
        rule_definition(key="broken", action=RuleAction.REQUIRE_APPROVAL),
    ],
    ids=["syntax", "unknown-field", "key", "no-action", "no-route"],
)
@pytest.mark.parametrize("is_first", [True, False], ids=["first", "last"])
def test_refuses_the_whole_bundle_when_one_rule_does_not_build(
    broken: RuleDefinition, is_first: bool
) -> None:
    good = rule_definition(key="good", expression="false")
    policy = policy_definition(*((broken, good) if is_first else (good, broken)))
    repository = InMemoryCompiledPolicyRepository()

    assert raised(evaluation_request(policy), repository) == ErrorCode.VALIDATION_FAILED
    assert repository.puts == []


def test_refuses_a_bundle_over_256_kib_without_reading_it() -> None:
    codec = FakeBundleCodec()
    repository = InMemoryCompiledPolicyRepository()
    request = evaluation_request(bundle=evaluation_request().bundle.ljust(MAX_BUNDLE + 1))

    assert raised(request, repository, codec) == ErrorCode.PAYLOAD_TOO_LARGE
    assert (codec.decoded, repository.puts) == ([], [])


def test_accepts_a_bundle_of_exactly_256_kib() -> None:
    request = evaluation_request(bundle=evaluation_request().bundle.ljust(MAX_BUNDLE))
    repository = InMemoryCompiledPolicyRepository()

    result = run(request, repository)

    assert result.decision.verdict == Verdict.ALLOW
    assert len(repository.puts) == 1


def test_keeps_the_size_of_the_sent_bundle_with_the_policy() -> None:
    bundle = evaluation_request().bundle.ljust(5_000)
    repository = InMemoryCompiledPolicyRepository()

    run(evaluation_request(bundle=bundle), repository)

    [put] = repository.puts
    assert put.bundle_bytes == 5_000


def test_accepts_500_rules() -> None:
    rules = (rule_definition(key=f"rule-{number}") for number in range(500))
    policy = policy_definition(*rules)
    repository = InMemoryCompiledPolicyRepository()
    use_case = EvaluateCallUseCase(policies=repository, codec=FakeBundleCodec())

    async def load() -> None:
        try:
            await use_case.execute(evaluation_request(policy), FixedStopwatch())
        except DomainError as error:
            # Building this many rules may take longer than the budget. It goes on anyway.
            assert error.code == ErrorCode.DEPENDENCY_UNAVAILABLE
        async with asyncio.timeout(5):
            while not repository.puts:
                await asyncio.sleep(0)

    asyncio.run(load())

    assert len(repository.puts[0].rules) == 500


# Arguments


@pytest.mark.parametrize(
    ("arguments_json", "code"),
    [
        (b'{"a": "PLANTED"', ErrorCode.VALIDATION_FAILED),
        (b'["PLANTED"]', ErrorCode.VALIDATION_FAILED),
        (b'{"a": 1, "a": "PLANTED"}', ErrorCode.VALIDATION_FAILED),
        (b'{"a": {"b": 1, "b": "PLANTED"}}', ErrorCode.VALIDATION_FAILED),
        (b'{"PLANTED": NaN}', ErrorCode.VALIDATION_FAILED),
        (b"", ErrorCode.VALIDATION_FAILED),
        (b'{"a": "PLANTED' + b"x" * (64 * 1024) + b'"}', ErrorCode.PAYLOAD_TOO_LARGE),
    ],
    ids=["cut", "array", "duplicate", "nested-duplicate", "nan", "empty", "too-large"],
)
def test_refuses_bad_ambiguous_and_too_large_arguments(
    arguments_json: bytes, code: ErrorCode
) -> None:
    policy = policy_definition()
    call = tool_call(arguments_json=arguments_json)
    request = evaluation_request(policy, call=call, bundle=b"")

    assert raised(request, loaded(policy)) == code


def arguments_of_bytes(size: int) -> bytes:
    return b'{"a":"' + b"x" * (size - 8) + b'"}'


def arguments_of_values(count: int) -> bytes:
    # The object, the list and each comma count one.
    return b'{"a":[' + b",".join([b"0"] * (count - 2)) + b"]}"


@pytest.mark.parametrize(
    "arguments_json",
    [arguments_of_bytes(64 * 1024 + 1), arguments_of_values(5_001)],
    ids=["one-byte-over-64-kib", "5001-values"],
)
def test_refuses_arguments_over_the_limits(arguments_json: bytes) -> None:
    policy = policy_definition()
    request = evaluation_request(policy, call=tool_call(arguments_json=arguments_json), bundle=b"")

    assert raised(request, loaded(policy)) == ErrorCode.PAYLOAD_TOO_LARGE


@pytest.mark.parametrize(
    "arguments_json",
    [arguments_of_bytes(64 * 1024), arguments_of_values(5_000)],
    ids=["64-kib", "5000-values"],
)
def test_reads_arguments_exactly_at_the_limits(arguments_json: bytes) -> None:
    policy = policy_definition()
    request = evaluation_request(policy, call=tool_call(arguments_json=arguments_json), bundle=b"")

    assert run(request, loaded(policy)).decision.verdict == Verdict.ALLOW


def test_no_repr_shows_an_argument_or_an_expression() -> None:
    policy = policy_definition(
        rule_definition(expression='args.a == "PLANTED"', agent_message="PLANTED")
    )
    call = tool_call(arguments={"a": "PLANTED", "PLANTED@example.com": 1})
    request = evaluation_request(policy, call=call)
    repository = InMemoryCompiledPolicyRepository()

    result = run(request, repository)

    assert result.decision.verdict == Verdict.BLOCK
    assert b"PLANTED" in request.bundle
    shown = f"{call!r}{request!r}{result!r}{repository.puts!r}"
    assert "PLANTED" not in shown
    assert "arguments_json" not in shown


# Time


@pytest.mark.parametrize("is_loaded", [True, False], ids=["loaded", "with-bundle"])
def test_stops_with_deadline_exceeded_not_with_a_verdict_when_the_time_is_used_up(
    is_loaded: bool,
) -> None:
    policy = policy_definition(rule_definition(key="one"), rule_definition(key="two"))
    request = evaluation_request(policy, bundle=b"" if is_loaded else None)

    def memory() -> InMemoryCompiledPolicyRepository:
        return loaded(policy) if is_loaded else InMemoryCompiledPolicyRepository()

    readings: list[float] = []

    class CountingStopwatch:
        def elapsed_ms(self) -> float:
            readings.append(0.0)
            return 0.0

    run(request, memory(), stopwatch=CountingStopwatch())

    assert readings
    for position in range(1, len(readings) + 1):
        stopwatch = FixedStopwatch(*[0.0] * (position - 1), 40.0)
        code = raised(request, memory(), stopwatch=stopwatch)
        assert code == ErrorCode.DEPENDENCY_UNAVAILABLE, f"reading {position}"


def test_reads_nothing_when_the_call_arrives_too_late() -> None:
    codec = FakeBundleCodec()
    repository = InMemoryCompiledPolicyRepository()

    code = raised(evaluation_request(), repository, codec, FixedStopwatch(40))

    assert code == ErrorCode.DEPENDENCY_UNAVAILABLE
    assert (codec.decoded, repository.puts) == ([], [])


@pytest.mark.parametrize("slow_rule", [1, 2, 3], ids=["first", "middle", "last"])
def test_looks_at_the_time_before_every_rule_and_after_the_last(slow_rule: int) -> None:
    ran: list[int] = []

    def note() -> bool:
        ran.append(1)
        return False

    class SlowRuleStopwatch:
        def elapsed_ms(self) -> float:
            return 40.0 if len(ran) >= slow_rule else 0.0

    policy = policy_definition()
    repository = InMemoryCompiledPolicyRepository()
    put_rules(repository, policy, tuple(scripted_rule(key, note) for key in ("aa", "bb", "cc")))
    request = evaluation_request(policy, bundle=b"")

    code = raised(request, repository, stopwatch=SlowRuleStopwatch())

    assert code == ErrorCode.DEPENDENCY_UNAVAILABLE
    assert len(ran) == slow_rule


@pytest.mark.parametrize(
    ("caller_waits_ms", "elapsed_ms", "is_in_time"),
    [
        (None, 39.9, True),
        (None, 40.0, False),
        (10.0, 9.9, True),
        (10.0, 10.0, False),
        (500.0, 40.0, False),
        (0.0, 0.0, False),
    ],
    ids=["under", "at", "under-caller", "at-caller", "patient-caller", "no-time"],
)
def test_the_budget_is_40_ms_or_less_when_the_caller_waits_less(
    caller_waits_ms: float | None, elapsed_ms: float, is_in_time: bool
) -> None:
    policy = policy_definition()
    request = evaluation_request(policy, bundle=b"", caller_waits_ms=caller_waits_ms)
    stopwatch = FixedStopwatch(elapsed_ms)

    if is_in_time:
        result = run(request, loaded(policy), stopwatch=stopwatch)
        assert result.decision.verdict == Verdict.ALLOW
    else:
        code = raised(request, loaded(policy), stopwatch=stopwatch)
        assert code == ErrorCode.DEPENDENCY_UNAVAILABLE


# Unexpected errors


@pytest.mark.parametrize(
    ("owner", "name"),
    [
        (InMemoryCompiledPolicyRepository, "get"),
        (FakeBundleCodec, "decode"),
        (InMemoryCompiledPolicyRepository, "put"),
        (JsonDocument, "parse"),
        (use_case_module, "scan_arguments"),
        (use_case_module, "is_tainted_send"),
        (use_case_module, "build_facts"),
        (use_case_module, "check_rule"),
        (use_case_module, "decide"),
    ],
    ids=["get", "decode", "put", "parse", "scan", "taint", "facts", "rules", "decide"],
)
@pytest.mark.parametrize("error", [RuntimeError("boom"), RecursionError()], ids=["run", "deep"])
def test_an_exception_in_any_step_gives_an_error_never_a_verdict(
    monkeypatch: pytest.MonkeyPatch, owner: object, name: str, error: Exception
) -> None:
    monkeypatch.setattr(owner, name, fail_with(error))
    request = evaluation_request(policy_definition(rule_definition()))

    with pytest.raises(type(error)) as caught:
        run(request, InMemoryCompiledPolicyRepository())

    assert caught.value is error
