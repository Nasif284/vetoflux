import grpc
import pytest
from google.rpc import error_details_pb2, status_pb2

from policy_engine.adapters.inbound.grpc.error_mapper import to_status
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode

STATUSES = {
    ErrorCode.VALIDATION_FAILED: grpc.StatusCode.INVALID_ARGUMENT,
    ErrorCode.TOO_MANY_RULES: grpc.StatusCode.INVALID_ARGUMENT,
    ErrorCode.PAYLOAD_TOO_LARGE: grpc.StatusCode.RESOURCE_EXHAUSTED,
    ErrorCode.POLICY_VERSION_UNKNOWN: grpc.StatusCode.NOT_FOUND,
    ErrorCode.DEPENDENCY_UNAVAILABLE: grpc.StatusCode.DEADLINE_EXCEEDED,
    ErrorCode.INTERNAL: grpc.StatusCode.INTERNAL,
}


def rich_status(status: grpc.Status) -> status_pb2.Status:
    for name, value in status.trailing_metadata:
        if name == "grpc-status-details-bin":
            assert isinstance(value, bytes)
            return status_pb2.Status.FromString(value)
    raise AssertionError("the status has no details")


@pytest.mark.parametrize("code", list(ErrorCode))
def test_every_error_code_becomes_its_status_with_one_error_info(code: ErrorCode) -> None:
    status = to_status(DomainError(code, "The request failed."))

    rich = rich_status(status)
    info = error_details_pb2.ErrorInfo()
    assert status.code == STATUSES[code]
    assert (rich.code, rich.message) == (STATUSES[code].value[0], status.details)
    assert len(rich.details) == 1
    assert rich.details[0].Unpack(info)
    assert (info.reason, info.domain, dict(info.metadata)) == (code.value, "vetoflux.dev", {})


@pytest.mark.parametrize("code", list(ErrorCode))
def test_the_status_message_of_a_code_is_fixed(code: ErrorCode) -> None:
    first = to_status(DomainError(code, "The request failed."))
    second = to_status(DomainError(code, "The request failed."))

    assert first.details.strip()
    assert first.details == second.details
