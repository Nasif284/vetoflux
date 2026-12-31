from dataclasses import dataclass, field

from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.enums.decision_reason import DecisionReason
from policy_engine.domain.enums.verdict import Verdict


@dataclass(frozen=True)
class RuleMatch:
    rule: Rule
    # True when the condition had no sure answer for this call.
    has_failed: bool


@dataclass(frozen=True)
class Decision:
    verdict: Verdict
    reason: DecisionReason
    # Empty when no rule matched.
    deciding_rule_key: str
    matched_rules: tuple[RuleMatch, ...]
    # Only set when a person has to approve.
    approval_route: str
    agent_message: str = field(repr=False)
