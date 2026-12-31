from policy_engine.domain.entities.tool_call import ToolCall
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.masking import MaskedArguments
from policy_engine.domain.value_objects.json_document import JsonValue


def build_facts(call: ToolCall, arguments: MaskedArguments) -> CallFacts:
    """Everything a rule can read about a tool call (docs/plan/api.md)."""
    kinds: list[JsonValue] = [*sorted(kind.name for kind in arguments.kinds)]
    return {
        "agent": {"name": call.agent.name, "environment": call.agent.environment.value},
        "call": {"kind": "tool"},
        "tool": {
            "name": call.tool_name,
            "upstream": call.upstream_name,
            "reads_private": call.labels.reads_private,
            "reads_untrusted": call.labels.reads_untrusted,
            "sends_external": call.labels.sends_external,
            "writes_data": call.labels.writes_data,
            "can_receive_pii": call.labels.can_receive_pii,
        },
        "session": {
            "id": call.session.id,
            "read_private": call.session.read_private,
            "read_untrusted": call.session.read_untrusted,
        },
        "pii": {"found": bool(kinds), "kinds": kinds},
        # Empty on a tool call, so a rule about models never matches one.
        "model": {"provider": "", "name": ""},
        "cost": {"estimate_usd": 0.0},
        "args": arguments.root,
    }
