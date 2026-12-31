from typing import Annotated

from pydantic import Field

from policy_engine.adapters.inbound.grpc.schemas.fields import Name, RequestSchema


class ScanToolDefinitionRequestSchema(RequestSchema):
    """The size of the definition is checked where it is read."""

    tool_name: Name
    definition_json: Annotated[bytes, Field(repr=False)]
