from collections.abc import Iterable

from policy_engine.domain.entities.decision import Decision, RuleMatch
from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.enums.decision_reason import DecisionReason
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.verdict import Verdict
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.services.taint_check import TAINTED_SEND_KEY

STRICTEST_FIRST = (RuleAction.BLOCK, RuleAction.REQUIRE_APPROVAL, RuleAction.ALLOW)
VERDICTS = {
    RuleAction.BLOCK: Verdict.BLOCK,
    RuleAction.REQUIRE_APPROVAL: Verdict.REQUIRE_APPROVAL,
    RuleAction.ALLOW: Verdict.ALLOW,
}


def check_rule(rule: Rule, facts: CallFacts, sql: SqlGuard) -> RuleMatch | None:
    """None when the rule does not apply to this call."""
    try:
        is_match = rule.condition.is_match(facts, sql)
    except Exception:
        # Security: whatever went wrong, a rule without an answer must not count as "no match".
        return RuleMatch(rule, has_failed=True)
    return RuleMatch(rule, has_failed=False) if is_match else None


def decide(matches: Iterable[RuleMatch], *, is_tainted: bool) -> Decision:
    """A tainted send blocks, then a failed rule blocks, then the strictest action wins."""
    ordered = tuple(sorted(matches, key=lambda match: (match.rule.priority, match.rule.key)))
    if is_tainted:
        return Decision(
            verdict=Verdict.BLOCK,
            reason=DecisionReason.TAINTED_SEND,
            deciding_rule_key=TAINTED_SEND_KEY,
            matched_rules=ordered,
            approval_route="",
            agent_message="",
        )
    # log_only is there to try a rule out, so it changes nothing, not even when it fails.
    deciding = [match for match in ordered if match.rule.action is not RuleAction.LOG_ONLY]
    if not deciding:
        return Decision(
            verdict=Verdict.ALLOW,
            reason=DecisionReason.NO_RULE_MATCHED,
            deciding_rule_key="",
            matched_rules=ordered,
            approval_route="",
            agent_message="",
        )
    first_failed = next((match.rule for match in deciding if match.has_failed), None)
    if first_failed:
        return _decided_by(first_failed, Verdict.BLOCK, DecisionReason.RULE_FAILED, ordered)
    # min() takes the first of equals, so the order above also settles ties.
    strictest = min(deciding, key=lambda match: STRICTEST_FIRST.index(match.rule.action)).rule
    return _decided_by(strictest, VERDICTS[strictest.action], DecisionReason.RULE, ordered)


def _decided_by(
    rule: Rule, verdict: Verdict, reason: DecisionReason, matches: tuple[RuleMatch, ...]
) -> Decision:
    return Decision(
        verdict=verdict,
        reason=reason,
        deciding_rule_key=rule.key,
        matched_rules=matches,
        approval_route=rule.approval_route if verdict is Verdict.REQUIRE_APPROVAL else "",
        agent_message=rule.agent_message,
    )
