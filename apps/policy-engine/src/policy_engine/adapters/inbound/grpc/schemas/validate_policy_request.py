from typing import Annotated

from pydantic import Field

from policy_engine.adapters.inbound.grpc.schemas.fields import RequestSchema, Uuid


class ValidatePolicyRequestSchema(RequestSchema):
    """Without the rules: a bad rule is an answer with its place and code, not an error."""

    policy_version_id: Uuid
    policy_version_no: Annotated[int, Field(ge=1)]
