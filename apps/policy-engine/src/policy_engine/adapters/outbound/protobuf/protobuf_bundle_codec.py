from google.protobuf.message import DecodeError
from vetoflux.policy.v1 import policy_bundle_pb2 as proto

from policy_engine.domain.entities.policy_definition import (
    MAX_RULES,
    PolicyDefinition,
    RuleDefinition,
)
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors

FORMAT_VERSION = 1
ACTION_NAMES = {action: f"RULE_ACTION_{action.name}" for action in RuleAction}
ACTIONS = {proto.RuleAction.Value(name): action for action, name in ACTION_NAMES.items()}


class ProtobufBundleCodec:
    """Writes and reads a policy as a `PolicyBundle` message."""

    def encode(self, policy: PolicyDefinition) -> bytes:
        bundle = proto.PolicyBundle(
            format_version=FORMAT_VERSION,
            workspace_id=policy.workspace_id,
            policy_version_id=policy.policy_version_id,
            policy_version_no=policy.policy_version_no,
            rules=[_to_proto(rule) for rule in policy.rules],
        )
        return bundle.SerializeToString(deterministic=True)

    def decode(self, bundle: bytes) -> PolicyDefinition:
        message = _parse(bundle)
        # Security: another version can give the same fields another meaning.
        if message is None or message.format_version != FORMAT_VERSION:
            raise PolicyEngineErrors.validation_failed()
        # Security: before the rules are read, because a small bundle can hold 131,000 empty ones.
        if len(message.rules) > MAX_RULES:
            raise PolicyEngineErrors.validation_failed()
        return PolicyDefinition(
            workspace_id=message.workspace_id,
            policy_version_id=message.policy_version_id,
            policy_version_no=message.policy_version_no,
            rules=tuple(_from_proto(rule) for rule in message.rules),
        )


def _parse(bundle: bytes) -> proto.PolicyBundle | None:
    try:
        return proto.PolicyBundle.FromString(bundle)
    except DecodeError:
        return None


def _to_proto(rule: RuleDefinition) -> proto.PolicyRule:
    return proto.PolicyRule(
        key=rule.key,
        priority=rule.priority,
        expression=rule.expression,
        action=None if rule.action is None else ACTION_NAMES[rule.action],
        approval_route=rule.approval_route,
        agent_message=rule.agent_message,
        is_enabled=rule.is_enabled,
    )


def _from_proto(rule: proto.PolicyRule) -> RuleDefinition:
    return RuleDefinition(
        key=rule.key,
        priority=rule.priority,
        expression=rule.expression,
        # None for an unset or unknown action, which the rule compiler refuses.
        action=ACTIONS.get(rule.action),
        approval_route=rule.approval_route,
        agent_message=rule.agent_message,
        is_enabled=rule.is_enabled,
    )
