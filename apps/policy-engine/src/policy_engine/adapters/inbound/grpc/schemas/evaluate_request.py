from typing import Annotated

from pydantic import Field

from policy_engine.adapters.inbound.grpc.schemas.fields import Name, RequestSchema, Uuid
from policy_engine.domain.enums.agent_environment import AgentEnvironment


class EvaluateRequestSchema(RequestSchema):
    """The sizes of the bundle and the arguments are checked where these are read."""

    mode: str
    policy_version_id: Uuid
    bundle_hash: Annotated[bytes, Field(min_length=32, max_length=32)]
    bundle: Annotated[bytes, Field(repr=False)]
    agent_id: Uuid
    agent_name: Name
    agent_environment: AgentEnvironment
    # Empty when the agent sent none.
    session_id: Annotated[str, Field(max_length=128)]
    read_private: bool | None
    read_untrusted: bool | None
    tool_id: Uuid
    tool_name: Name
    upstream_id: Uuid
    upstream_name: Name
    reads_private: bool | None
    reads_untrusted: bool | None
    sends_external: bool | None
    writes_data: bool | None
    can_receive_pii: bool
    arguments_json: Annotated[bytes, Field(repr=False)]
