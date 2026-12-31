from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.enums.rule_action import RuleAction


def rule_definition(
    *,
    key: str = "block-refunds",
    priority: int = 10,
    expression: str = 'tool.name == "stripe_refund"',
    action: RuleAction | None = RuleAction.BLOCK,
    approval_route: str = "",
    agent_message: str = "",
    is_enabled: bool = True,
) -> RuleDefinition:
    return RuleDefinition(
        key=key,
        priority=priority,
        expression=expression,
        action=action,
        approval_route=approval_route,
        agent_message=agent_message,
        is_enabled=is_enabled,
    )


def policy_definition(
    *rules: RuleDefinition,
    workspace_id: str = "11111111-1111-4111-8111-111111111111",
    policy_version_id: str = "22222222-2222-4222-8222-222222222222",
    policy_version_no: int = 3,
) -> PolicyDefinition:
    return PolicyDefinition(
        workspace_id=workspace_id,
        policy_version_id=policy_version_id,
        policy_version_no=policy_version_no,
        rules=rules,
    )
