from dataclasses import dataclass, field

from policy_engine.domain.enums.rule_action import RuleAction

MAX_RULES = 500
MAX_BUNDLE_BYTES = 1024 * 1024


@dataclass(frozen=True)
class RuleDefinition:
    """A rule as its author wrote it. Nothing about it is checked yet."""

    key: str
    priority: int
    expression: str = field(repr=False)
    # None when the caller set no action, or one S2 does not know.
    action: RuleAction | None
    approval_route: str
    agent_message: str = field(repr=False)
    is_enabled: bool


@dataclass(frozen=True)
class PolicyDefinition:
    workspace_id: str
    policy_version_id: str
    policy_version_no: int
    rules: tuple[RuleDefinition, ...]
