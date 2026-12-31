import pytest

from policy_engine.domain.entities.policy_definition import RuleDefinition
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.rule_compiler import compile_rule
from policy_engine.domain.services.sql_guard import SqlGuard
from tests.builders.policy import rule_definition

APPROVAL = RuleAction.REQUIRE_APPROVAL


def refused(definition: RuleDefinition) -> RuleRefused:
    with pytest.raises(RuleRefused) as caught:
        compile_rule(definition)
    return caught.value


def position(error: RuleRefused) -> tuple[RuleProblemCode, int, int]:
    return error.code, error.line, error.column


@pytest.mark.parametrize(
    "definition",
    [
        rule_definition(key=""),
        rule_definition(key="a"),
        rule_definition(key="a" * 61),
        rule_definition(key="block-refunds\n"),
        rule_definition(key="Block-refunds"),
        rule_definition(key="block_refunds"),
        rule_definition(key="block refunds"),
        rule_definition(key="builtin:tainted-send"),
        rule_definition(key="rule-\u0661\u0662"),
        rule_definition(action=None),
        rule_definition(action=APPROVAL),
        rule_definition(action=APPROVAL, approval_route="a"),
        rule_definition(action=APPROVAL, approval_route="a" * 41),
        rule_definition(action=APPROVAL, approval_route="finance\n"),
        rule_definition(action=APPROVAL, approval_route="Finance"),
        rule_definition(action=APPROVAL, approval_route="team:finance"),
        rule_definition(action=RuleAction.BLOCK, approval_route="finance"),
        rule_definition(action=RuleAction.ALLOW, approval_route="finance"),
        rule_definition(action=RuleAction.LOG_ONLY, approval_route="finance"),
        rule_definition(agent_message="a" * 501),
    ],
    ids=[
        "empty-key",
        "one-character-key",
        "61-character-key",
        "key-trailing-newline",
        "key-upper-case",
        "key-underscore",
        "key-space",
        "key-builtin",
        "key-non-ascii-digits",
        "no-action",
        "approval-without-route",
        "one-character-route",
        "41-character-route",
        "route-trailing-newline",
        "route-upper-case",
        "route-colon",
        "route-on-block",
        "route-on-allow",
        "route-on-log-only",
        "501-character-message",
    ],
)
def test_refuses_an_invalid_rule(definition: RuleDefinition) -> None:
    assert position(refused(definition)) == (RuleProblemCode.INVALID_RULE, 0, 0)


@pytest.mark.parametrize(
    ("expression", "code", "line", "column"),
    [
        ("true &&\n  )", RuleProblemCode.SYNTAX, 2, 3),
        ('tool.nme == "x"', RuleProblemCode.UNKNOWN_FIELD, 1, 6),
        ('tool.name.matches("a")', RuleProblemCode.UNKNOWN_FUNCTION, 1, 11),
        (f'tool.name == "{"a" * 4096}"', RuleProblemCode.TOO_COMPLEX, 1, 1),
    ],
    ids=["syntax", "unknown-field", "unknown-function", "too-long"],
)
def test_passes_on_what_the_condition_refuses(
    expression: str, code: RuleProblemCode, line: int, column: int
) -> None:
    assert position(refused(rule_definition(expression=expression))) == (code, line, column)


def test_a_refusal_never_quotes_the_rule() -> None:
    definition = rule_definition(
        expression='tool.name == "PLANTED" &&', agent_message="PLANTED" * 100
    )

    error = refused(definition)

    assert "PLANTED" not in f"{error}{error!r}{vars(error)}"


@pytest.mark.parametrize(
    "definition",
    [
        rule_definition(key="ab"),
        rule_definition(key="a" * 60),
        rule_definition(action=APPROVAL, approval_route="ab"),
        rule_definition(action=APPROVAL, approval_route="a" * 40),
        rule_definition(agent_message="\u00e9" * 500),
        rule_definition(action=RuleAction.ALLOW),
        rule_definition(action=RuleAction.LOG_ONLY),
    ],
    ids=[
        "2-character-key",
        "60-character-key",
        "2-character-route",
        "40-character-route",
        "500-characters",
        "allow",
        "log-only",
    ],
)
def test_keeps_what_the_rule_says(definition: RuleDefinition) -> None:
    rule = compile_rule(definition)

    assert (rule.key, rule.priority, rule.action) == (
        definition.key,
        definition.priority,
        definition.action,
    )
    assert (rule.approval_route, rule.agent_message) == (
        definition.approval_route,
        definition.agent_message,
    )


@pytest.mark.parametrize(
    ("name", "is_match"), [("stripe_refund", True), ("send_email", False)], ids=["match", "other"]
)
def test_the_condition_runs_the_expression(name: str, is_match: bool) -> None:
    facts: CallFacts = {"tool": {"name": name}, "args": {}}

    assert compile_rule(rule_definition()).condition.is_match(facts, SqlGuard()) is is_match
