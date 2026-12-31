import asyncio
from itertools import pairwise

import pytest

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.validate_policy import ValidationResult
from policy_engine.application.use_cases.validate_policy import ValidatePolicyUseCase
from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from policy_engine.domain.value_objects.rule_problem import RuleProblem
from tests.builders.policy import policy_definition, rule_definition
from tests.fakes.services.fake_bundle_codec import FakeBundleCodec
from tests.fakes.services.fixed_stopwatch import FixedStopwatch

MAX_BUNDLE = 262_144
UNGUARDED = RuleProblemCode.UNGUARDED_ARGUMENT
NO_EFFECT = RuleProblemCode.ALLOW_HAS_NO_EFFECT


def validate(
    policy: PolicyDefinition,
    codec: FakeBundleCodec | None = None,
    stopwatch: Stopwatch | None = None,
) -> ValidationResult:
    use_case = ValidatePolicyUseCase(codec or FakeBundleCodec())
    return asyncio.run(use_case.execute(policy, stopwatch or FixedStopwatch()))


def raised(
    policy: PolicyDefinition, codec: FakeBundleCodec, stopwatch: Stopwatch | None = None
) -> DomainError:
    with pytest.raises(DomainError) as caught:
        validate(policy, codec, stopwatch)
    assert "PLANTED" not in f"{caught.value}{caught.value!r}{vars(caught.value)}"
    assert caught.value.__context__ is None
    return caught.value


def numbered(count: int, *, is_enabled: bool = True) -> list[RuleDefinition]:
    return [
        rule_definition(
            key=f"rule-{number}",
            expression='tool.name == "PLANTED"',
            agent_message="PLANTED",
            is_enabled=is_enabled,
        )
        for number in range(count)
    ]


def assert_no_bundle(result: ValidationResult) -> None:
    assert not result.is_valid
    assert result.bundle == b""
    assert result.bundle_hash is None


@pytest.mark.parametrize(
    "rules",
    [
        numbered(501),
        numbered(501, is_enabled=False),
        [*numbered(500), rule_definition(is_enabled=False)],
    ],
    ids=["enabled", "disabled", "one-disabled-over"],
)
def test_answers_too_many_rules_for_501_rules(rules: list[RuleDefinition]) -> None:
    codec = FakeBundleCodec()

    # A late stopwatch: the count is refused before the first rule is looked at.
    error = raised(policy_definition(*rules), codec, FixedStopwatch(10_000))

    assert error.code == ErrorCode.TOO_MANY_RULES
    assert codec.encoded == []


def test_accepts_500_rules() -> None:
    assert validate(policy_definition(*numbered(500))).is_valid


@pytest.mark.parametrize(
    "readings",
    [(4000.0,), (60_000.0,), (0.0, 4000.0), (0.0, 1.0, 4000.0)],
    ids=["at-the-budget", "far-over", "second-rule", "third-rule"],
)
def test_stops_when_the_time_is_used_up(readings: tuple[float, ...]) -> None:
    codec = FakeBundleCodec()

    error = raised(policy_definition(*numbered(5)), codec, FixedStopwatch(*readings))

    assert error.code == ErrorCode.DEPENDENCY_UNAVAILABLE
    assert codec.encoded == []


def test_validates_just_under_the_time_budget() -> None:
    result = validate(policy_definition(*numbered(5)), stopwatch=FixedStopwatch(3999.9))

    assert result.is_valid


def test_lets_other_work_run_between_rules() -> None:
    checks: list[float] = []
    seen: list[int] = []

    class CountingStopwatch:
        def elapsed_ms(self) -> float:
            checks.append(0.0)
            return 0.0

    async def run() -> None:
        use_case = ValidatePolicyUseCase(FakeBundleCodec())
        validation = asyncio.create_task(
            use_case.execute(policy_definition(*numbered(50)), CountingStopwatch())
        )
        while not validation.done():
            seen.append(len(checks))
            await asyncio.sleep(0)
        await validation

    asyncio.run(run())

    assert any(0 < count < 50 for count in seen)


def test_compiles_one_rule_at_a_time_across_concurrent_validations(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    compiled: list[str] = []
    build = CelRule.build

    def watched(_cls: type[CelRule], expression: str) -> CelRule:
        compiled.append(expression)
        return build(expression)

    monkeypatch.setattr(CelRule, "build", classmethod(watched))
    seen = [0]

    async def scenario() -> None:
        use_case = ValidatePolicyUseCase(FakeBundleCodec())
        validations = [
            asyncio.create_task(
                use_case.execute(policy_definition(*numbered(10)), FixedStopwatch())
            )
            for _ in range(3)
        ]
        while not all(validation.done() for validation in validations):
            await asyncio.sleep(0)
            seen.append(len(compiled))
        await asyncio.gather(*validations)

    asyncio.run(scenario())

    assert seen[-1] == 30
    assert max(after - before for before, after in pairwise(seen)) == 1


def test_valid_false_for_a_rule_that_does_not_compile() -> None:
    codec = FakeBundleCodec()
    policy = policy_definition(
        rule_definition(key="broken", expression="args.amount >"),
        rule_definition(key="unguarded", expression="args.amount > 1000"),
    )

    result = validate(policy, codec)

    assert_no_bundle(result)
    assert [(error.rule_key, error.code) for error in result.errors] == [
        ("broken", RuleProblemCode.SYNTAX)
    ]
    assert result.warnings == (RuleProblem("unguarded", UNGUARDED, 0, 0),)
    assert codec.encoded == []


def test_names_the_rule_line_and_column_and_never_quotes_the_expression() -> None:
    policy = policy_definition(
        rule_definition(key="syntax", priority=9, expression='tool.name == "PLANTED" &&\n  a b'),
        rule_definition(key="fine", priority=8),
        rule_definition(key="field", priority=7, expression='tool.nme == "PLANTED"'),
        rule_definition(key="BAD", priority=6, agent_message="PLANTED"),
        rule_definition(key="no-action", priority=5, action=None),
        rule_definition(key="types", priority=4, expression='tool.name > 5 || "PLANTED" > 5'),
    )

    result = validate(policy)

    assert result.errors == (
        RuleProblem("syntax", RuleProblemCode.SYNTAX, 2, 5),
        RuleProblem("field", RuleProblemCode.UNKNOWN_FIELD, 1, 6),
        RuleProblem("BAD", RuleProblemCode.INVALID_RULE, 0, 0),
        RuleProblem("no-action", RuleProblemCode.INVALID_RULE, 0, 0),
        RuleProblem("types", RuleProblemCode.NOT_BOOLEAN, 0, 0),
    )
    assert "PLANTED" not in f"{result!r}{result.errors!r}{result.warnings!r}"


@pytest.mark.parametrize(
    "expression",
    ["tool.name > 5", "tool.writes_data && tool.name > 5"],
    ids=["both-samples", "one-sample"],
)
def test_refuses_a_rule_that_would_block_every_call(expression: str) -> None:
    result = validate(policy_definition(rule_definition(key="types", expression=expression)))

    assert_no_bundle(result)
    assert result.errors == (RuleProblem("types", RuleProblemCode.NOT_BOOLEAN, 0, 0),)


@pytest.mark.parametrize(
    "first_expression", ["true", "args.a >"], ids=["first-is-fine", "first-is-broken"]
)
def test_reports_every_later_rule_with_the_same_key(first_expression: str) -> None:
    policy = policy_definition(
        rule_definition(key="same", expression=first_expression),
        rule_definition(key="same"),
        rule_definition(key="same"),
    )

    result = validate(policy)

    duplicate = RuleProblem("same", RuleProblemCode.DUPLICATE_KEY, 0, 0)
    assert_no_bundle(result)
    assert result.errors[-2:] == (duplicate, duplicate)
    assert len(result.errors) == (2 if first_expression == "true" else 3)


@pytest.mark.parametrize(
    "action",
    [RuleAction.BLOCK, RuleAction.LOG_ONLY],
    ids=["block", "log-only"],
)
@pytest.mark.parametrize(
    "expression",
    [
        "args.amount > 1000",
        "tool.sends_external && args.amount > 1",
        "!tool.writes_data && args.amount > 1",
        'agent.environment == "production" && args.amount > 1',
    ],
    ids=["alone", "sends", "does-not-write", "production"],
)
def test_warns_about_an_unguarded_argument(expression: str, action: RuleAction) -> None:
    rule = rule_definition(key="amount", expression=expression, action=action)

    result = validate(policy_definition(rule))

    assert result.is_valid
    assert result.warnings == (RuleProblem("amount", UNGUARDED, 0, 0),)
    assert result.bundle_hash == BundleHash.of(result.bundle)


@pytest.mark.parametrize(
    "expression",
    [
        "has(args.amount) && args.amount > 1000",
        'tool.name == "stripe_refund" && args.amount > 1000',
        "tool.writes_data",
    ],
    ids=["has", "tool-name", "no-arguments"],
)
def test_does_not_warn_about_a_guarded_rule(expression: str) -> None:
    result = validate(policy_definition(rule_definition(expression=expression)))

    assert (result.errors, result.warnings) == ((), ())


def test_warns_about_an_unguarded_argument_and_an_allow_rule() -> None:
    policy = policy_definition(
        rule_definition(key="amount", expression="args.amount > 1000"),
        rule_definition(key="let-through", action=RuleAction.ALLOW),
        rule_definition(key="both", expression="args.flag", action=RuleAction.ALLOW),
    )

    result = validate(policy)

    assert result.is_valid
    assert len(result.warnings) == 4
    assert set(result.warnings) == {
        RuleProblem("amount", UNGUARDED, 0, 0),
        RuleProblem("let-through", NO_EFFECT, 0, 0),
        RuleProblem("both", UNGUARDED, 0, 0),
        RuleProblem("both", NO_EFFECT, 0, 0),
    }


def test_warns_about_a_text_that_can_never_match() -> None:
    expression = 'has(args.q) &&\n  sql.statement(args.q) == "DELETE"'
    rule = rule_definition(key="sql-block-delete", expression=expression)

    result = validate(policy_definition(rule))

    assert result.is_valid
    assert result.warnings == (
        RuleProblem("sql-block-delete", RuleProblemCode.IMPOSSIBLE_VALUE, 2, 28),
    )
    assert "DELETE" not in repr(result)


@pytest.mark.parametrize(
    "disabled",
    [
        rule_definition(key="off", expression="args.a >", is_enabled=False),
        rule_definition(key="BAD KEY", action=None, is_enabled=False),
        rule_definition(key="off", expression="tool.name > 5", is_enabled=False),
        rule_definition(key="off", expression="args.amount > 1", is_enabled=False),
        rule_definition(key="off", action=RuleAction.ALLOW, is_enabled=False),
        rule_definition(key="on", is_enabled=False),
    ],
    ids=["syntax", "invalid", "types", "unguarded", "allow", "same-key"],
)
@pytest.mark.parametrize("is_first", [True, False], ids=["before", "after"])
def test_leaves_a_disabled_rule_out(disabled: RuleDefinition, is_first: bool) -> None:
    enabled = rule_definition(key="on")
    rules = (disabled, enabled) if is_first else (enabled, disabled)
    codec = FakeBundleCodec()

    result = validate(policy_definition(*rules), codec)

    assert (result.errors, result.warnings) == ((), ())
    assert codec.encoded == [policy_definition(enabled)]


@pytest.mark.parametrize("size", [MAX_BUNDLE + 1, 2 * MAX_BUNDLE], ids=["one-byte-over", "twice"])
def test_refuses_a_bundle_over_256_kib(size: int) -> None:
    policy = policy_definition(rule_definition(key="amount", expression="args.amount > 1"))

    result = validate(policy, FakeBundleCodec(size))

    assert_no_bundle(result)
    assert result.errors == (RuleProblem("", RuleProblemCode.BUNDLE_TOO_LARGE, 0, 0),)
    assert result.warnings == (RuleProblem("amount", UNGUARDED, 0, 0),)


def test_accepts_a_bundle_of_exactly_256_kib() -> None:
    result = validate(policy_definition(rule_definition()), FakeBundleCodec(MAX_BUNDLE))

    assert result.is_valid
    assert len(result.bundle) == MAX_BUNDLE
    assert result.bundle_hash == BundleHash.of(result.bundle)


def test_encodes_the_enabled_rules_sorted_by_priority_then_key() -> None:
    last = rule_definition(key="aa", priority=20)
    second = rule_definition(key="b-rule", priority=10)
    third = rule_definition(key="c-rule", priority=10)
    first = rule_definition(key="zz", priority=-1)
    codec = FakeBundleCodec()

    result = validate(policy_definition(last, third, first, second), codec)

    assert codec.encoded == [policy_definition(first, second, third, last)]
    assert result.bundle == FakeBundleCodec().encode(codec.encoded[0])
    assert result.bundle_hash == BundleHash.of(result.bundle)


def test_the_same_rules_give_the_same_bytes() -> None:
    one = rule_definition(key="one", priority=1)
    two = rule_definition(key="two", priority=2)

    forward = validate(policy_definition(one, two))
    backward = validate(policy_definition(two, one))

    assert forward.bundle != b""
    assert (forward.bundle, forward.bundle_hash) == (backward.bundle, backward.bundle_hash)


def test_a_policy_without_rules_is_valid() -> None:
    codec = FakeBundleCodec()

    result = validate(policy_definition(), codec)

    assert (result.is_valid, result.errors, result.warnings) == (True, (), ())
    assert codec.encoded == [policy_definition()]
    assert result.bundle_hash == BundleHash.of(result.bundle)


def test_no_repr_shows_an_expression_or_a_message() -> None:
    rule = rule_definition(
        expression='args.a == "PLANTED"', action=RuleAction.ALLOW, agent_message="PLANTED"
    )
    policy = policy_definition(rule)

    result = validate(policy)

    assert b"PLANTED" in result.bundle
    assert result.warnings
    assert "PLANTED" not in f"{rule!r}{policy!r}{result!r}{result.warnings!r}"
