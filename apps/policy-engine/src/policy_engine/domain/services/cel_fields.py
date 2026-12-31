from policy_engine.domain.value_objects.json_document import JsonValue

# What a rule may read (docs/plan/api.md). Any name is allowed below `args`, so it is not here.
FIELDS: dict[str, dict[str, type]] = {
    "agent": {"name": str, "environment": str},
    "call": {"kind": str},
    "tool": {
        "name": str,
        "upstream": str,
        "reads_private": bool,
        "reads_untrusted": bool,
        "sends_external": bool,
        "writes_data": bool,
        "can_receive_pii": bool,
    },
    "session": {"id": str, "read_private": bool, "read_untrusted": bool},
    "pii": {"found": bool, "kinds": list},
    "model": {"provider": str, "name": str},
    "cost": {"estimate_usd": float},
}

# The values of one call: every name of FIELDS, and "args" with the masked arguments.
type CallFacts = dict[str, dict[str, JsonValue]]
