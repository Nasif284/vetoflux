import json
from collections.abc import Mapping

from vetoflux.policy.v1 import policy_bundle_pb2
from vetoflux.policy.v1 import policy_engine_pb2 as proto

from policy_engine.domain.value_objects.bundle_hash import BundleHash

REQUEST_ID = "44444444-4444-4444-8444-444444444444"
WORKSPACE_ID = "11111111-1111-4111-8111-111111111111"
POLICY_VERSION_ID = "22222222-2222-4222-8222-222222222222"
AGENT_ID = "55555555-5555-4555-8555-555555555555"
TOOL_ID = "66666666-6666-4666-8666-666666666666"
UPSTREAM_ID = "77777777-7777-4777-8777-777777777777"


def evaluate_request(
    *,
    workspace_id: str = WORKSPACE_ID,
    tool_name: str = "read_ticket",
    bundle: bytes = b"",
    bundle_hash: bytes | None = None,
    arguments: Mapping[str, object] | None = None,
) -> proto.EvaluateRequest:
    """A valid call of a clean session with a tool that has no label."""
    return proto.EvaluateRequest(
        request_id=REQUEST_ID,
        workspace_id=workspace_id,
        mode=proto.EVALUATION_MODE_LIVE,
        policy=proto.PolicyReference(
            policy_version_id=POLICY_VERSION_ID,
            bundle_hash=BundleHash.of(bundle).value if bundle_hash is None else bundle_hash,
            bundle=bundle,
        ),
        agent=proto.AgentContext(
            id=AGENT_ID, name="support-agent", environment=proto.AGENT_ENVIRONMENT_STAGING
        ),
        session=proto.SessionContext(id="session-1", read_private=False, read_untrusted=False),
        tool_call=proto.ToolCall(
            tool_id=TOOL_ID,
            tool_name=tool_name,
            upstream_id=UPSTREAM_ID,
            upstream_name="helpdesk",
            labels=proto.ToolLabels(
                reads_private=False,
                reads_untrusted=False,
                sends_external=False,
                writes_data=False,
                can_receive_pii=False,
            ),
            arguments_json=json.dumps(dict(arguments or {})).encode(),
        ),
    )


def policy_rule(
    *,
    key: str = "block-refunds",
    priority: int = 10,
    expression: str = 'tool.name == "stripe_refund"',
    action: policy_bundle_pb2.RuleAction = policy_bundle_pb2.RULE_ACTION_BLOCK,
    approval_route: str = "",
    agent_message: str = "",
    is_enabled: bool = True,
) -> policy_bundle_pb2.PolicyRule:
    return policy_bundle_pb2.PolicyRule(
        key=key,
        priority=priority,
        expression=expression,
        action=action,
        approval_route=approval_route,
        agent_message=agent_message,
        is_enabled=is_enabled,
    )


def validate_request(
    *rules: policy_bundle_pb2.PolicyRule, workspace_id: str = WORKSPACE_ID
) -> proto.ValidatePolicyRequest:
    return proto.ValidatePolicyRequest(
        request_id=REQUEST_ID,
        workspace_id=workspace_id,
        policy_version_id=POLICY_VERSION_ID,
        policy_version_no=3,
        rules=rules,
    )


def scan_request(
    content: str | bytes | None = "Your ticket is closed.",
    *,
    direction: proto.ScanDirection = proto.SCAN_DIRECTION_TOOL_RESULT,
    workspace_id: str = WORKSPACE_ID,
) -> proto.ScanRequest:
    """A str is sent as text, bytes as json, and None sets neither."""
    return proto.ScanRequest(
        request_id=REQUEST_ID,
        workspace_id=workspace_id,
        direction=direction,
        text=content if isinstance(content, str) else None,
        json=content if isinstance(content, bytes) else None,
    )


def scan_tool_definition_request(
    definition_json: bytes = b'{"description": "Reads one ticket."}',
    *,
    tool_name: str = "read_ticket",
    workspace_id: str = WORKSPACE_ID,
) -> proto.ScanToolDefinitionRequest:
    return proto.ScanToolDefinitionRequest(
        request_id=REQUEST_ID,
        workspace_id=workspace_id,
        tool_name=tool_name,
        definition_json=definition_json,
    )


def metadata_for(
    message: (
        proto.EvaluateRequest
        | proto.ValidatePolicyRequest
        | proto.ScanRequest
        | proto.ScanToolDefinitionRequest
    ),
) -> tuple[tuple[str, str], ...]:
    return (
        ("x-vf-request-id", message.request_id),
        ("x-vf-workspace-id", message.workspace_id),
    )
