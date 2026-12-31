import pytest

from policy_engine.domain.services.cel_fields import FIELDS, CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sample_calls import SAMPLE_CALLS, answers_samples


def booleans(facts: CallFacts) -> set[object]:
    return {
        facts[root][name]
        for root, names in FIELDS.items()
        for name, kind in names.items()
        if kind is bool
    }


@pytest.mark.parametrize("facts", SAMPLE_CALLS, ids=["first", "second"])
def test_a_sample_has_every_field_with_its_type_and_no_arguments(facts: CallFacts) -> None:
    assert facts.keys() == FIELDS.keys() | {"args"}
    assert facts["args"] == {}
    for root, names in FIELDS.items():
        assert {name: type(value) for name, value in facts[root].items()} == names


def test_one_sample_has_every_boolean_false_and_one_every_boolean_true() -> None:
    assert len(SAMPLE_CALLS) == 2
    assert sorted(map(booleans, SAMPLE_CALLS), key=repr) == [{False}, {True}]


@pytest.mark.parametrize(
    "expression",
    [
        "args.amount > 1000",
        "args.flag",
        "tool.sends_external && args.amount > 1",
        "!tool.writes_data && args.amount > 1",
        'agent.environment == "production" && args.amount > 1',
        "tool.name > 5",
        "tool.writes_data && tool.name > 5",
    ],
    ids=[
        "missing-argument",
        "argument-alone",
        "only-true-sample-fails",
        "only-false-sample-fails",
        "production",
        "wrong-types",
        "wrong-types-in-one-sample",
    ],
)
def test_no_answer_for_one_sample_is_no_answer(expression: str) -> None:
    assert not answers_samples(CelRule.build(expression))


@pytest.mark.parametrize(
    "expression",
    [
        "true",
        "false",
        "tool.writes_data",
        "has(args.amount) && args.amount > 1000",
        'tool.name == "stripe_refund" && args.amount > 1000',
        "cost.estimate_usd > 1.5",
        '"EMAIL" in pii.kinds',
    ],
    ids=["true", "false", "boolean-field", "guarded", "tool-guard", "cost", "pii-kinds"],
)
def test_true_or_false_for_both_samples_is_an_answer(expression: str) -> None:
    assert answers_samples(CelRule.build(expression))
