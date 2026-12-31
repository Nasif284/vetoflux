import grpc

from policy_engine.adapters.inbound.grpc.schemas.fields import RequestSchema
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors

REQUEST_ID = "x-vf-request-id"
WORKSPACE_ID = "x-vf-workspace-id"


def check_metadata(context: grpc.aio.ServicerContext[bytes, bytes], request: RequestSchema) -> None:
    """Refuses a call whose metadata names another request or workspace than its body."""
    metadata = list(context.invocation_metadata() or ())
    expected = {REQUEST_ID: request.request_id, WORKSPACE_ID: request.workspace_id}
    for name, value in expected.items():
        # Security: exactly one value, so no two readers can pick different ones.
        if [sent for key, sent in metadata if key == name] != [value]:
            raise PolicyEngineErrors.validation_failed()
