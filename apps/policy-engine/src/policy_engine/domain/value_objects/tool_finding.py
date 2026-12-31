from dataclasses import dataclass, field

from policy_engine.domain.enums.tool_finding import FindingSeverity, ToolFindingKind


@dataclass(frozen=True)
class ToolFinding:
    """A place in a tool definition that a person should look at."""

    kind: ToolFindingKind
    severity: FindingSeverity
    # Security: both hold text of the upstream, so no repr shows them.
    json_pointer: str = field(repr=False)
    excerpt: str = field(repr=False)
