from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors

UUID_PATTERN = r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"

# Lower case only: ids are compared as text with those in the bundle and the metadata.
Uuid = Annotated[str, Field(pattern=UUID_PATTERN)]
Name = Annotated[str, Field(min_length=1, max_length=128)]


class RequestSchema(BaseModel):
    model_config = ConfigDict(strict=True, frozen=True, extra="forbid", hide_input_in_errors=True)

    request_id: Uuid
    workspace_id: Uuid


def check[Schema: RequestSchema](schema: type[Schema], **fields: object) -> Schema:
    try:
        return schema.model_validate(fields)
    except ValidationError:
        # Security: raised below, because Pydantic's error holds the input.
        pass
    raise PolicyEngineErrors.validation_failed()
