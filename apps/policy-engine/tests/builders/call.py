import json
from collections.abc import Mapping

from policy_engine.application.ports.use_cases.evaluate_call import EvaluationRequest
from policy_engine.domain.entities.policy_definition import PolicyDefinition
from policy_engine.domain.entities.tool_call import Agent, Session, ToolCall, ToolLabels
from policy_engine.domain.enums.agent_environment import AgentEnvironment
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from tests.builders.policy import policy_definition
from tests.fakes.services.fake_bundle_codec import FakeBundleCodec

NO_LABELS = ToolLabels(
    reads_private=False,
    reads_untrusted=False,
    sends_external=False,
    writes_data=False,
    can_receive_pii=False,
)


def tool_call(
    *,
    tool_name: str = "read_ticket",
    upstream_name: str = "helpdesk",
    agent_name: str = "support-agent",
    environment: AgentEnvironment = AgentEnvironment.STAGING,
    session_id: str = "session-1",
    read_private: bool = False,
    read_untrusted: bool = False,
    labels: ToolLabels = NO_LABELS,
    arguments: Mapping[str, object] | None = None,
    arguments_json: bytes | None = None,
) -> ToolCall:
    if arguments_json is None:
        arguments_json = json.dumps(dict(arguments or {})).encode()
    return ToolCall(
        agent=Agent(name=agent_name, environment=environment),
        session=Session(id=session_id, read_private=read_private, read_untrusted=read_untrusted),
        tool_name=tool_name,
        upstream_name=upstream_name,
        labels=labels,
        arguments_json=arguments_json,
    )


def evaluation_request(
    policy: PolicyDefinition | None = None,
    *,
    call: ToolCall | None = None,
    bundle: bytes | None = None,
    bundle_hash: BundleHash | None = None,
    workspace_id: str | None = None,
    policy_version_id: str | None = None,
    caller_waits_ms: float | None = None,
) -> EvaluationRequest:
    """Sends the bundle of the policy. `bundle=b""` sends none, and keeps the policy's hash."""
    policy = policy or policy_definition()
    encoded = FakeBundleCodec().encode(policy)
    sent = encoded if bundle is None else bundle
    return EvaluationRequest(
        workspace_id=policy.workspace_id if workspace_id is None else workspace_id,
        policy_version_id=(
            policy.policy_version_id if policy_version_id is None else policy_version_id
        ),
        bundle_hash=bundle_hash or BundleHash.of(sent or encoded),
        bundle=sent,
        call=call or tool_call(),
        caller_waits_ms=caller_waits_ms,
    )
