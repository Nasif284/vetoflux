from dataclasses import dataclass, field
from typing import Self

from policy_engine.domain.enums.agent_environment import AgentEnvironment


@dataclass(frozen=True)
class Agent:
    name: str
    environment: AgentEnvironment


@dataclass(frozen=True)
class ToolLabels:
    reads_private: bool
    reads_untrusted: bool
    sends_external: bool
    writes_data: bool
    can_receive_pii: bool

    @classmethod
    def from_request(
        cls,
        *,
        reads_private: bool | None,
        reads_untrusted: bool | None,
        sends_external: bool | None,
        writes_data: bool | None,
        can_receive_pii: bool,
    ) -> Self:
        # Security: an unset label counts as true, the value that restricts the tool.
        return cls(
            reads_private=reads_private is not False,
            reads_untrusted=reads_untrusted is not False,
            sends_external=sends_external is not False,
            writes_data=writes_data is not False,
            can_receive_pii=can_receive_pii,
        )


@dataclass(frozen=True)
class Session:
    """The conversation as it was before this call. S1 keeps the flags, S2 only reads them."""

    id: str
    read_private: bool
    read_untrusted: bool

    @classmethod
    def from_request(
        cls, *, session_id: str, read_private: bool | None, read_untrusted: bool | None
    ) -> Self:
        # Security: unset means unknown. Else an agent could look clean by naming no session.
        return cls(
            id=session_id,
            read_private=read_private is not False,
            read_untrusted=read_untrusted is not False,
        )


@dataclass(frozen=True)
class ToolCall:
    agent: Agent
    session: Session
    tool_name: str
    upstream_name: str
    labels: ToolLabels
    # Security: the real arguments, so not in repr.
    arguments_json: bytes = field(repr=False)
