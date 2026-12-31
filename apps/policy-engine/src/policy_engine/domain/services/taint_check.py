from policy_engine.domain.entities.tool_call import Session, ToolLabels

# A workspace rule cannot have this name, because rule keys have no colon.
TAINTED_SEND_KEY = "builtin:tainted-send"


def is_tainted_send(labels: ToolLabels, session: Session) -> bool:
    """Outside text may have told the agent to send out the private data it has read."""
    # The tool's own reads_* labels do not count: a new tool has them all until a person looks.
    return labels.sends_external and session.read_private and session.read_untrusted
