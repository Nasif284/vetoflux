from dataclasses import dataclass, field

from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.services.cel_rule import CelRule


@dataclass(frozen=True)
class Rule:
    """One enabled rule of a policy, checked and ready to run."""

    key: str
    # Lower comes first. It only decides which of two equal actions is named.
    priority: int
    condition: CelRule = field(repr=False)
    action: RuleAction
    approval_route: str
    agent_message: str = field(repr=False)
