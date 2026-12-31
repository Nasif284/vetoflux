import grpc
from google.protobuf.any_pb2 import Any
from google.rpc.error_details_pb2 import ErrorInfo
from google.rpc.status_pb2 import Status
from grpc_status import rpc_status

from policy_engine.domain.errors.domain_error import DomainError, ErrorCode

ERROR_DOMAIN = "vetoflux.dev"
STATUS_CODES = {
    ErrorCode.VALIDATION_FAILED: grpc.StatusCode.INVALID_ARGUMENT,
    ErrorCode.TOO_MANY_RULES: grpc.StatusCode.INVALID_ARGUMENT,
    ErrorCode.PAYLOAD_TOO_LARGE: grpc.StatusCode.RESOURCE_EXHAUSTED,
    ErrorCode.POLICY_VERSION_UNKNOWN: grpc.StatusCode.NOT_FOUND,
    ErrorCode.DEPENDENCY_UNAVAILABLE: grpc.StatusCode.DEADLINE_EXCEEDED,
    ErrorCode.INTERNAL: grpc.StatusCode.INTERNAL,
}


def to_status(error: DomainError) -> grpc.Status:
    return _status(STATUS_CODES[error.code], error.message, error.code)


def _status(status: grpc.StatusCode, message: str, code: ErrorCode | None = None) -> grpc.Status:
    details = []
    if code is not None:
        detail = Any()
        detail.Pack(ErrorInfo(reason=code.value, domain=ERROR_DOMAIN))
        details.append(detail)
    number: int = status.value[0]
    return rpc_status.to_status(Status(code=number, message=message, details=details))


TOO_MANY_CALLS = _status(
    grpc.StatusCode.UNAVAILABLE, "Too many calls at once.", ErrorCode.DEPENDENCY_UNAVAILABLE
)
UNEXPECTED = _status(grpc.StatusCode.INTERNAL, "An unexpected error.", ErrorCode.INTERNAL)
NOT_IMPLEMENTED = _status(grpc.StatusCode.UNIMPLEMENTED, "This method does not exist yet.")
