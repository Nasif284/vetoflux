from itertools import product

import pytest
from hypothesis import given
from hypothesis import strategies as st

from policy_engine.domain.entities.decision import Decision, RuleMatch
from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.entities.tool_call import Session, ToolLabels
from policy_engine.domain.enums.decision_reason import DecisionReason
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.verdict import Verdict
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.decision_rules import check_rule, decide
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.services.taint_check import TAINTED_SEND_KEY, is_tainted_send

ALWAYS = CelRule.build("true")
# From the strictest to the weakest.
DECIDING = [RuleAction.BLOCK, RuleAction.REQUIRE_APPROVAL, RuleAction.ALLOW]
VERDICTS = {
    RuleAction.BLOCK: Verdict.BLOCK,
    RuleAction.REQUIRE_APPROVAL: Verdict.REQUIRE_APPROVAL,
    RuleAction.ALLOW: Verdict.ALLOW,
}


def rule(
    key: str = "a",
    action: RuleAction = RuleAction.BLOCK,
    *,
    priority: int = 10,
    condition: CelRule = ALWAYS,
) -> Rule:
    return Rule(
        key=key,
        priority=priority,
        condition=condition,
        action=action,
        approval_route=f"route-{key}",
        agent_message=f"message-{key}",
    )


def match(
    key: str = "a",
    action: RuleAction = RuleAction.BLOCK,
    *,
    priority: int = 10,
    has_failed: bool = False,
) -> RuleMatch:
    return RuleMatch(rule=rule(key, action, priority=priority), has_failed=has_failed)


def raising_condition(error: Exception) -> CelRule:
    class Raising(CelRule):
        def is_match(self, facts: CallFacts, sql: SqlGuard) -> bool:
            raise error

    return Raising.build("true")


def keys(decision: Decision) -> list[str]:
    return [found.rule.key for found in decision.matched_rules]


@pytest.mark.parametrize(
    "error",
    [
        EvaluationFailed(),
        RuntimeError("boom"),
        KeyError("args"),
        RecursionError(),
        MemoryError(),
    ],
    ids=["evaluation-failed", "runtime", "key", "recursion", "memory"],
)
def test_a_rule_that_raises_any_exception_is_a_failed_match(error: Exception) -> None:
    broken = rule(condition=raising_condition(error))

    assert check_rule(broken, {}, SqlGuard()) == RuleMatch(rule=broken, has_failed=True)


@pytest.mark.parametrize(
    "expression",
    ["args.amount > 1000", 'sql.statement(args.amount) == "drop"'],
    ids=["missing-argument", "unreadable-sql"],
)
def test_a_real_rule_without_a_sure_answer_is_a_failed_match(expression: str) -> None:
    broken = rule(condition=CelRule.build(expression))

    found = check_rule(broken, {"args": {}}, SqlGuard())

    assert found == RuleMatch(rule=broken, has_failed=True)


def test_a_false_condition_is_no_match() -> None:
    assert check_rule(rule(condition=CelRule.build("false")), {}, SqlGuard()) is None


def test_a_true_condition_is_a_match() -> None:
    matched = rule()

    assert check_rule(matched, {}, SqlGuard()) == RuleMatch(rule=matched, has_failed=False)


@pytest.mark.parametrize(
    "matches",
    [
        [],
        [match(action=RuleAction.ALLOW)],
        [match(action=RuleAction.REQUIRE_APPROVAL)],
        [match(action=RuleAction.BLOCK)],
        [match(action=RuleAction.ALLOW, has_failed=True)],
        [match(action=RuleAction.LOG_ONLY)],
        [match("a", RuleAction.ALLOW), match("b", has_failed=True)],
    ],
    ids=["nothing", "allow", "approval", "block", "failed", "log-only", "allow-and-failed"],
)
def test_a_tainted_send_is_blocked_whatever_matched(matches: list[RuleMatch]) -> None:
    decision = decide(matches, is_tainted=True)

    assert decision == Decision(
        verdict=Verdict.BLOCK,
        reason=DecisionReason.TAINTED_SEND,
        deciding_rule_key=TAINTED_SEND_KEY,
        matched_rules=tuple(matches),
        approval_route="",
        agent_message="",
    )


def test_an_allow_rule_cannot_lift_the_built_in_block() -> None:
    labels = ToolLabels(
        reads_private=False,
        reads_untrusted=False,
        sends_external=True,
        writes_data=False,
        can_receive_pii=False,
    )
    session = Session(id="s-1", read_private=True, read_untrusted=True)
    found = check_rule(rule(action=RuleAction.ALLOW), {}, SqlGuard())
    assert found is not None

    decision = decide([found], is_tainted=is_tainted_send(labels, session))

    assert (decision.verdict, decision.reason) == (Verdict.BLOCK, DecisionReason.TAINTED_SEND)


@pytest.mark.parametrize("action", DECIDING)
def test_a_failed_rule_blocks_whatever_its_action(action: RuleAction) -> None:
    failed = match("a", action, has_failed=True)

    decision = decide([failed], is_tainted=False)

    assert decision == Decision(
        verdict=Verdict.BLOCK,
        reason=DecisionReason.RULE_FAILED,
        deciding_rule_key="a",
        matched_rules=(failed,),
        approval_route="",
        agent_message="message-a",
    )


@pytest.mark.parametrize("action", DECIDING)
def test_a_failed_rule_is_named_before_a_matched_one(action: RuleAction) -> None:
    matched = match("a", action, priority=1)
    failed = match("b", RuleAction.ALLOW, priority=99, has_failed=True)

    decision = decide([matched, failed], is_tainted=False)

    assert (decision.verdict, decision.reason, decision.deciding_rule_key) == (
        Verdict.BLOCK,
        DecisionReason.RULE_FAILED,
        "b",
    )
    assert decision.agent_message == "message-b"
    assert decision.approval_route == ""


@pytest.mark.parametrize(("first", "second"), list(product(DECIDING, repeat=2)))
def test_strictest_action_wins_for_every_pair_of_actions(
    first: RuleAction, second: RuleAction
) -> None:
    matches = [match("a", first), match("b", second)]
    strictest = min(first, second, key=DECIDING.index)
    winner = "a" if first == strictest else "b"
    route = f"route-{winner}" if strictest == RuleAction.REQUIRE_APPROVAL else ""

    decision = decide(matches, is_tainted=False)

    assert decision == Decision(
        verdict=VERDICTS[strictest],
        reason=DecisionReason.RULE,
        deciding_rule_key=winner,
        matched_rules=tuple(matches),
        approval_route=route,
        agent_message=f"message-{winner}",
    )


@pytest.mark.parametrize("has_failed", [False, True], ids=["matched", "failed"])
@pytest.mark.parametrize(
    ("first", "second", "winner"),
    [
        (("a", 20), ("b", 10), "b"),
        (("b", 10), ("a", 10), "a"),
        (("rule-10", 5), ("rule-2", 5), "rule-10"),
    ],
    ids=["lower-priority", "smaller-key", "key-as-text"],
)
def test_equal_rules_are_ordered_by_priority_then_key(
    first: tuple[str, int], second: tuple[str, int], winner: str, has_failed: bool
) -> None:
    matches = [
        match(key, priority=priority, has_failed=has_failed) for key, priority in (first, second)
    ]

    decision = decide(matches, is_tainted=False)

    assert decision.deciding_rule_key == winner
    assert decision.agent_message == f"message-{winner}"
    assert keys(decision)[0] == winner
    assert decide(reversed(matches), is_tainted=False) == decision


def test_matched_rules_are_sorted_by_priority_then_key_not_by_action() -> None:
    matches = [
        match("c", RuleAction.BLOCK, priority=30),
        match("b", RuleAction.LOG_ONLY, priority=20),
        match("d", RuleAction.ALLOW, priority=10),
        match("a", RuleAction.REQUIRE_APPROVAL, priority=20),
    ]

    decision = decide(matches, is_tainted=False)

    assert keys(decision) == ["d", "a", "b", "c"]
    assert decision.deciding_rule_key == "c"


@pytest.mark.parametrize("is_tainted", [False, True], ids=["clean", "tainted"])
def test_matches_that_can_be_read_once_are_all_kept(is_tainted: bool) -> None:
    decision = decide((match(key) for key in ["a", "b"]), is_tainted=is_tainted)

    assert decision.verdict == Verdict.BLOCK
    assert keys(decision) == ["a", "b"]


@pytest.mark.parametrize("has_failed", [False, True], ids=["matched", "failed"])
def test_log_only_alone_is_recorded_and_allows(has_failed: bool) -> None:
    logged = match("a", RuleAction.LOG_ONLY, has_failed=has_failed)

    decision = decide([logged], is_tainted=False)

    assert decision == Decision(
        verdict=Verdict.ALLOW,
        reason=DecisionReason.NO_RULE_MATCHED,
        deciding_rule_key="",
        matched_rules=(logged,),
        approval_route="",
        agent_message="",
    )


@pytest.mark.parametrize("has_failed", [False, True], ids=["matched", "failed"])
@pytest.mark.parametrize("action", DECIDING)
def test_log_only_is_recorded_never_changes_the_verdict_and_does_not_block_when_it_fails(
    action: RuleAction, has_failed: bool
) -> None:
    logged = match("a", RuleAction.LOG_ONLY, priority=1, has_failed=has_failed)
    deciding = match("b", action)

    decision = decide([deciding, logged], is_tainted=False)

    assert (decision.verdict, decision.reason, decision.deciding_rule_key) == (
        VERDICTS[action],
        DecisionReason.RULE,
        "b",
    )
    assert decision.agent_message == "message-b"
    assert decision.matched_rules == (logged, deciding)


def test_nothing_matched_allows() -> None:
    assert decide([], is_tainted=False) == Decision(
        verdict=Verdict.ALLOW,
        reason=DecisionReason.NO_RULE_MATCHED,
        deciding_rule_key="",
        matched_rules=(),
        approval_route="",
        agent_message="",
    )


def test_a_rule_can_block_with_only_read_untrusted_set() -> None:
    condition = CelRule.build("session.read_untrusted && tool.sends_external")
    facts: CallFacts = {
        "session": {"read_private": False, "read_untrusted": True},
        "tool": {"sends_external": True},
    }
    found = check_rule(rule(condition=condition), facts, SqlGuard())
    assert found is not None

    decision = decide([found], is_tainted=False)

    assert (decision.verdict, decision.reason, decision.deciding_rule_key) == (
        Verdict.BLOCK,
        DecisionReason.RULE,
        "a",
    )


any_matches = st.lists(
    st.builds(
        match,
        key=st.text("abc-123", min_size=1, max_size=4),
        action=st.sampled_from(RuleAction),
        priority=st.integers(min_value=0, max_value=3),
        has_failed=st.booleans(),
    ),
    max_size=8,
    unique_by=lambda found: found.rule.key,
)


@given(data=st.data(), matches=any_matches, is_tainted=st.booleans())
def test_allows_only_when_nothing_blocks_and_the_order_never_matters(
    data: st.DataObject, matches: list[RuleMatch], is_tainted: bool
) -> None:
    decision = decide(matches, is_tainted=is_tainted)

    counted = [found for found in matches if found.rule.action != RuleAction.LOG_ONLY]
    may_allow = not is_tainted and not any(
        found.has_failed or found.rule.action != RuleAction.ALLOW for found in counted
    )
    assert (decision.verdict == Verdict.ALLOW) is may_allow
    assert decide(data.draw(st.permutations(matches)), is_tainted=is_tainted) == decision


def test_the_repr_of_a_rule_shows_neither_the_message_nor_the_condition() -> None:
    planted = Rule(
        key="a",
        priority=10,
        condition=CelRule.build('tool.name == "PLANTED"'),
        action=RuleAction.BLOCK,
        approval_route="",
        agent_message="PLANTED",
    )

    text = repr(planted)

    assert "PLANTED" not in text
    assert "agent_message" not in text
    assert "condition" not in text
