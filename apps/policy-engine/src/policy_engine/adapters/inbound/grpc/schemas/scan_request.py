from typing import Annotated

from pydantic import Field

from policy_engine.adapters.inbound.grpc.schemas.fields import RequestSchema


class ScanRequestSchema(RequestSchema):
    """The size of the content is checked where it is read."""

    direction: str
    # None when the caller sent the other one. An empty content is not None.
    content_json: Annotated[bytes | None, Field(repr=False)]
    content_text: Annotated[str | None, Field(repr=False)]
