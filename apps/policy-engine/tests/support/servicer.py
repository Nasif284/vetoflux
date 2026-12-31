"""An in-process server with the servicer, and a client that sends it raw bytes."""

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from io import StringIO

import grpc
from google.rpc import error_details_pb2, status_pb2
from vetoflux.policy.v1 import policy_engine_pb2 as proto

from policy_engine.adapters.inbound.grpc.error_mapper import to_status
from policy_engine.adapters.inbound.grpc.policy_servicer import PolicyServicer
from policy_engine.adapters.outbound.logging.json_logger import create_logger
from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.evaluate_call import EvaluateCall
from policy_engine.application.ports.use_cases.scan_content import ScanContent
from policy_engine.application.ports.use_cases.scan_tool_definition import ScanToolDefinition
from policy_engine.application.ports.use_cases.validate_policy import ValidatePolicy
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from tests.builders.messages import (
    evaluate_request,
    metadata_for,
    policy_rule,
    scan_request,
    scan_tool_definition_request,
    validate_request,
)
from tests.fakes.services.fixed_stopwatch import FixedStopwatch
from tests.fakes.use_cases.recording_evaluate_call import RecordingEvaluateCall
from tests.fakes.use_cases.recording_scan_content import RecordingScanContent
from tests.fakes.use_cases.recording_scan_tool_definition import RecordingScanToolDefinition
from tests.fakes.use_cases.recording_validate_policy import RecordingValidatePolicy

SERVICE = "/vetoflux.policy.v1.PolicyEngine/"

type Request = (
    proto.EvaluateRequest
    | proto.ValidatePolicyRequest
    | proto.ScanRequest
    | proto.ScanToolDefinitionRequest
)


def request_for(method: str) -> Request:
    """A valid request of the method."""
    requests: dict[str, Callable[[], Request]] = {
        "Evaluate": evaluate_request,
        "ValidatePolicy": lambda: validate_request(policy_rule()),
        "Scan": scan_request,
        "ScanToolDefinition": scan_tool_definition_request,
    }
    return requests[method]()


type Metadata = tuple[tuple[str, str], ...]


@dataclass(frozen=True)
class Answer:
    code: grpc.StatusCode
    details: str
    errors: tuple[error_details_pb2.ErrorInfo, ...]
    detail_count: int
    body: bytes
    # Everything about a failure that reaches the caller.
    wire: str

    @property
    def reason(self) -> str:
        assert (self.detail_count, len(self.errors)) == (1, 1)
        assert self.errors[0].domain == "vetoflux.dev"
        return self.errors[0].reason

    def evaluation(self) -> proto.EvaluateResponse:
        assert self.code == grpc.StatusCode.OK, self.details
        return proto.EvaluateResponse.FromString(self.body)

    def validation(self) -> proto.ValidatePolicyResponse:
        assert self.code == grpc.StatusCode.OK, self.details
        return proto.ValidatePolicyResponse.FromString(self.body)

    def scan(self) -> proto.ScanResponse:
        assert self.code == grpc.StatusCode.OK, self.details
        return proto.ScanResponse.FromString(self.body)

    def tool_scan(self) -> proto.ScanToolDefinitionResponse:
        assert self.code == grpc.StatusCode.OK, self.details
        return proto.ScanToolDefinitionResponse.FromString(self.body)


def failure(error: grpc.aio.AioRpcError) -> Answer:
    packed = [
        value
        for name, value in error.trailing_metadata() or ()
        if name == "grpc-status-details-bin" and isinstance(value, bytes)
    ]
    status = status_pb2.Status.FromString(packed[0]) if packed else status_pb2.Status()
    errors = []
    for detail in status.details:
        info = error_details_pb2.ErrorInfo()
        if detail.Unpack(info):
            errors.append(info)
    wire = f"{error.details()} {status} {error.trailing_metadata()} {error.debug_error_string()}"
    return Answer(
        error.code(), error.details() or "", tuple(errors), len(status.details), b"", wire
    )


class Client:
    def __init__(self, channel: grpc.aio.Channel) -> None:
        self._channel = channel

    def start(
        self, method: str, data: bytes, metadata: Metadata, timeout: float | None = None
    ) -> "grpc.aio.UnaryUnaryCall[bytes, bytes]":
        send: grpc.aio.UnaryUnaryMultiCallable[bytes, bytes] = self._channel.unary_unary(
            SERVICE + method
        )
        return send(data, metadata=metadata, timeout=timeout)

    async def send(
        self, method: str, data: bytes, metadata: Metadata, timeout: float | None = None
    ) -> Answer:
        try:
            body = await self.start(method, data, metadata, timeout)
        except grpc.aio.AioRpcError as error:
            return failure(error)
        return Answer(grpc.StatusCode.OK, "", (), 0, body, "")

    async def evaluate(
        self,
        message: proto.EvaluateRequest,
        metadata: Metadata | None = None,
        timeout: float | None = None,
    ) -> Answer:
        sent = metadata_for(message) if metadata is None else metadata
        return await self.send("Evaluate", message.SerializeToString(), sent, timeout)

    async def validate(
        self, message: proto.ValidatePolicyRequest, metadata: Metadata | None = None
    ) -> Answer:
        sent = metadata_for(message) if metadata is None else metadata
        return await self.send("ValidatePolicy", message.SerializeToString(), sent)

    async def request(self, message: Request, metadata: Metadata | None = None) -> Answer:
        # Each request message is named after its method.
        method = message.DESCRIPTOR.name.removesuffix("Request")
        sent = metadata_for(message) if metadata is None else metadata
        return await self.send(method, message.SerializeToString(), sent)

    async def call(self, method: str) -> Answer:
        return await self.request(request_for(method))


class Service:
    def __init__(
        self,
        *,
        evaluate: EvaluateCall | None = None,
        validate: ValidatePolicy | None = None,
        scan: ScanContent | None = None,
        scan_tool: ScanToolDefinition | None = None,
        start_stopwatch: Callable[[], Stopwatch] = FixedStopwatch,
        max_open_calls: int | None = None,
    ) -> None:
        self.evaluate_call = RecordingEvaluateCall()
        self.validate_policy = RecordingValidatePolicy()
        self.scan_content = RecordingScanContent()
        self.scan_tool_definition = RecordingScanToolDefinition()
        self._log = StringIO()
        limit = {} if max_open_calls is None else {"max_open_calls": max_open_calls}
        self._servicer = PolicyServicer(
            evaluate_call=evaluate or self.evaluate_call,
            validate_policy=validate or self.validate_policy,
            scan_content=scan or self.scan_content,
            scan_tool_definition=scan_tool or self.scan_tool_definition,
            start_stopwatch=start_stopwatch,
            logger=create_logger(level="info", stream=self._log),
            **limit,
        )

    @asynccontextmanager
    async def running(self) -> AsyncIterator[Client]:
        server = grpc.aio.server()
        server.add_generic_rpc_handlers((self._servicer.handlers(),))
        port = server.add_insecure_port("127.0.0.1:0")
        await server.start()
        try:
            async with grpc.aio.insecure_channel(f"127.0.0.1:{port}") as channel:
                yield Client(channel)
        finally:
            await server.stop(grace=1)

    def evaluate(
        self,
        message: proto.EvaluateRequest,
        metadata: Metadata | None = None,
        timeout: float | None = None,
    ) -> Answer:
        async def once() -> Answer:
            async with self.running() as client:
                return await client.evaluate(message, metadata, timeout)

        return asyncio.run(once())

    def validate(
        self, message: proto.ValidatePolicyRequest, metadata: Metadata | None = None
    ) -> Answer:
        async def once() -> Answer:
            async with self.running() as client:
                return await client.validate(message, metadata)

        return asyncio.run(once())

    def request(self, message: Request, metadata: Metadata | None = None) -> Answer:
        async def once() -> Answer:
            async with self.running() as client:
                return await client.request(message, metadata)

        return asyncio.run(once())

    def send(self, method: str, data: bytes, metadata: Metadata) -> Answer:
        async def once() -> Answer:
            async with self.running() as client:
                return await client.send(method, data, metadata)

        return asyncio.run(once())

    @property
    def log_text(self) -> str:
        return self._log.getvalue()

    def log_lines(self) -> list[dict[str, object]]:
        return [json.loads(line) for line in self.log_text.splitlines()]

    def log_line(self) -> dict[str, object]:
        lines = self.log_lines()
        assert len(lines) == 1, lines
        assert lines[0]["msg"] == "call_done"
        assert "[redacted]" not in lines[0].values()
        return lines[0]


async def until(condition: Callable[[], bool]) -> None:
    async with asyncio.timeout(5):
        while not condition():
            await asyncio.sleep(0.005)


def fixed_message(error: DomainError) -> str:
    return to_status(error).details


def assert_refused(answer: Answer) -> None:
    assert answer.code == grpc.StatusCode.INVALID_ARGUMENT
    assert answer.reason == ErrorCode.VALIDATION_FAILED
    assert answer.details == fixed_message(PolicyEngineErrors.validation_failed())
    assert answer.body == b""
