import re

from policy_engine.domain.entities.policy_definition import RuleDefinition
from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services.cel_rule import CelRule

# The same patterns as rule_key in S4 and route_key in S3.
RULE_KEY = re.compile(r"[a-z0-9-]{2,60}")
APPROVAL_ROUTE = re.compile(r"[a-z0-9-]{2,40}")
MAX_MESSAGE_CHARACTERS = 500


def compile_rule(definition: RuleDefinition) -> Rule:
    """Raises RuleRefused when the rule may not run."""
    if (
        definition.action is None
        or not RULE_KEY.fullmatch(definition.key)
        or not _has_right_route(definition)
        or len(definition.agent_message) > MAX_MESSAGE_CHARACTERS
    ):
        raise RuleRefused(RuleProblemCode.INVALID_RULE, 0, 0)
    return Rule(
        key=definition.key,
        priority=definition.priority,
        condition=CelRule.build(definition.expression),
        action=definition.action,
        approval_route=definition.approval_route,
        agent_message=definition.agent_message,
    )


def _has_right_route(definition: RuleDefinition) -> bool:
    if definition.action is RuleAction.REQUIRE_APPROVAL:
        return APPROVAL_ROUTE.fullmatch(definition.approval_route) is not None
    return not definition.approval_route
