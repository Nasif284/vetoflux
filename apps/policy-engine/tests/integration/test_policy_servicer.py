import asyncio
import json
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from io import StringIO

import grpc
import pytest
from google.rpc import error_details_pb2, status_pb2
from vetoflux.policy.v1 import policy_bundle_pb2
from vetoflux.policy.v1 import policy_engine_pb2 as proto

from policy_engine.adapters.inbound.grpc.error_mapper import to_status
from policy_engine.adapters.inbound.grpc.mappers import PROBLEM_MESSAGES
from policy_engine.adapters.inbound.grpc.policy_servicer import PolicyServicer
from policy_engine.adapters.outbound.logging.json_logger import create_logger
from policy_engine.adapters.outbound.memory.in_memory_compiled_policy_repository import (
    InMemoryCompiledPolicyRepository,
)
from policy_engine.adapters.outbound.protobuf.protobuf_bundle_codec import ProtobufBundleCodec
from policy_engine.adapters.outbound.system.monotonic_stopwatch import MonotonicStopwatch
from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.evaluate_call import (
    EvaluateCall,
    EvaluationRequest,
    EvaluationResult,
)
from policy_engine.application.ports.use_cases.validate_policy import (
    ValidatePolicy,
    ValidationResult,
)
from policy_engine.application.use_cases.evaluate_call import EvaluateCallUseCase
from policy_engine.application.use_cases.validate_policy import ValidatePolicyUseCase
from policy_engine.domain.entities.decision import Decision, RuleMatch
from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.entities.tool_call import Agent, Session, ToolCall, ToolLabels
from policy_engine.domain.enums.agent_environment import AgentEnvironment
from policy_engine.domain.enums.decision_reason import DecisionReason
from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.enums.verdict import Verdict
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import read_sql
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from policy_engine.domain.value_objects.detection import Detection
from policy_engine.domain.value_objects.rule_problem import RuleProblem
from tests.builders.messages import (
    POLICY_VERSION_ID,
    REQUEST_ID,
    WORKSPACE_ID,
    evaluate_request,
    metadata_for,
    policy_rule,
    validate_request,
)
from tests.fakes.services.fixed_stopwatch import FixedStopwatch
from tests.fakes.use_cases.recording_evaluate_call import NOTHING_MATCHED, RecordingEvaluateCall
from tests.fakes.use_cases.recording_validate_policy import RecordingValidatePolicy

SERVICE = "/vetoflux.policy.v1.PolicyEngine/"
METHODS = ("Evaluate", "ValidatePolicy")
WORKSPACE_B = "33333333-3333-4333-8333-333333333333"
PLANTED = "PLANTED"

# The libraries set themselves up on first use, which must not eat a call's 40 ms.
CelRule.build("true")
read_sql("SELECT 1")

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

    async def call(self, method: str) -> Answer:
        if method == "Evaluate":
            return await self.evaluate(evaluate_request())
        return await self.validate(validate_request(policy_rule()))


class Service:
    def __init__(
        self,
        *,
        evaluate: EvaluateCall | None = None,
        validate: ValidatePolicy | None = None,
        start_stopwatch: Callable[[], Stopwatch] = FixedStopwatch,
        max_open_calls: int | None = None,
    ) -> None:
        self.evaluate_call = RecordingEvaluateCall()
        self.validate_policy = RecordingValidatePolicy()
        self._log = StringIO()
        limit = {} if max_open_calls is None else {"max_open_calls": max_open_calls}
        self._servicer = PolicyServicer(
            evaluate_call=evaluate or self.evaluate_call,
            validate_policy=validate or self.validate_policy,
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


USE_CASE_ERRORS = [
    (PolicyEngineErrors.validation_failed(), grpc.StatusCode.INVALID_ARGUMENT),
    (PolicyEngineErrors.too_many_rules(), grpc.StatusCode.INVALID_ARGUMENT),
    (PolicyEngineErrors.payload_too_large(), grpc.StatusCode.RESOURCE_EXHAUSTED),
    (PolicyEngineErrors.policy_version_unknown(), grpc.StatusCode.NOT_FOUND),
    (PolicyEngineErrors.time_budget_used_up(), grpc.StatusCode.DEADLINE_EXCEEDED),
    (DomainError(ErrorCode.INTERNAL, "Something failed."), grpc.StatusCode.INTERNAL),
]

UNEXPECTED = [RuntimeError, ValueError, KeyError, RecursionError, MemoryError, EvaluationFailed]


def failing(method: str, error: BaseException) -> Service:
    if method == "Evaluate":
        return Service(evaluate=RecordingEvaluateCall(error=error))
    return Service(validate=RecordingValidatePolicy(error=error))


def ask(service: Service, method: str) -> Answer:
    if method == "Evaluate":
        return service.evaluate(evaluate_request())
    return service.validate(validate_request(policy_rule()))


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("error_class", UNEXPECTED)
def test_an_unexpected_exception_is_internal_and_its_text_goes_nowhere(
    method: str, error_class: type[Exception]
) -> None:
    service = failing(method, error_class(PLANTED))

    answer = ask(service, method)

    assert (answer.code, answer.reason) == (grpc.StatusCode.INTERNAL, ErrorCode.INTERNAL)
    assert answer.body == b""
    assert PLANTED not in answer.wire + service.log_text
    line = service.log_line()
    assert (line["status"], line["code"]) == ("INTERNAL", ErrorCode.INTERNAL)
    assert line["error"] == error_class.__name__


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize(("error", "status"), USE_CASE_ERRORS)
def test_an_error_of_a_use_case_becomes_its_status(
    method: str, error: DomainError, status: grpc.StatusCode
) -> None:
    service = failing(method, error)

    answer = ask(service, method)

    assert (answer.code, answer.reason) == (status, error.code)
    assert answer.details == fixed_message(error)
    assert answer.body == b""
    line = service.log_line()
    assert (line["status"], line["code"]) == (status.name, error.code)
    assert (line["request_id"], line["workspace_id"]) == (REQUEST_ID, WORKSPACE_ID)


def held(method: str, hold: asyncio.Event) -> tuple[Service, Callable[[], int]]:
    evaluate = RecordingEvaluateCall(hold=hold)
    validate = RecordingValidatePolicy(hold=hold)
    service = Service(evaluate=evaluate, validate=validate, max_open_calls=1)
    if method == "Evaluate":
        return service, lambda: len(evaluate.requests)
    return service, lambda: len(validate.policies)


@pytest.mark.parametrize("refused", METHODS)
@pytest.mark.parametrize("open_method", METHODS)
def test_refuses_a_call_over_the_limit_that_both_methods_share(
    open_method: str, refused: str
) -> None:
    async def scenario() -> tuple[Answer, Answer, Answer, int]:
        hold = asyncio.Event()
        service, open_calls = held(open_method, hold)
        async with service.running() as client:
            first = asyncio.create_task(client.call(open_method))
            await until(lambda: open_calls() == 1)
            async with asyncio.timeout(5):
                second = await client.call(refused)
            reached = open_calls()
            hold.set()
            return await first, second, await client.call(refused), reached

    first, second, after, reached = asyncio.run(scenario())

    assert second.code == grpc.StatusCode.UNAVAILABLE
    assert second.reason == ErrorCode.DEPENDENCY_UNAVAILABLE
    assert reached == 1
    assert (first.code, after.code) == (grpc.StatusCode.OK, grpc.StatusCode.OK)


def test_takes_100_calls_at_once_and_refuses_the_next_one() -> None:
    async def scenario() -> tuple[list[Answer], Answer]:
        hold = asyncio.Event()
        evaluate = RecordingEvaluateCall(hold=hold)
        service = Service(evaluate=evaluate)
        async with service.running() as client:
            open_calls = [asyncio.create_task(client.call("Evaluate")) for _ in range(100)]
            await until(lambda: len(evaluate.requests) == 100)
            async with asyncio.timeout(5):
                over = await client.call("Evaluate")
            hold.set()
            return await asyncio.gather(*open_calls), over

    answers, over = asyncio.run(scenario())

    assert over.code == grpc.StatusCode.UNAVAILABLE
    assert {answer.code for answer in answers} == {grpc.StatusCode.OK}


@pytest.mark.parametrize(
    "error", [PolicyEngineErrors.policy_version_unknown(), RuntimeError(), MemoryError()]
)
def test_a_failed_call_gives_its_slot_back(error: Exception) -> None:
    async def scenario() -> list[Answer]:
        service = Service(evaluate=RecordingEvaluateCall(error=error), max_open_calls=1)
        async with service.running() as client:
            return [await client.call("Evaluate") for _ in range(3)]

    answers = asyncio.run(scenario())

    assert grpc.StatusCode.UNAVAILABLE not in {answer.code for answer in answers}


def test_a_refused_message_gives_its_slot_back() -> None:
    async def scenario() -> list[Answer]:
        service = Service(max_open_calls=1)
        async with service.running() as client:
            refused = [await client.send("Evaluate", b"\xff", ()) for _ in range(2)]
            return [*refused, await client.call("Evaluate")]

    answers = asyncio.run(scenario())

    assert [answer.code.name for answer in answers] == [
        "INVALID_ARGUMENT",
        "INVALID_ARGUMENT",
        "OK",
    ]


def test_a_cancelled_call_gives_its_slot_back_and_is_logged() -> None:
    hold = asyncio.Event()
    evaluate = RecordingEvaluateCall(hold=hold)
    service = Service(evaluate=evaluate, max_open_calls=1)

    async def scenario() -> Answer:
        async with service.running() as client:
            message = evaluate_request()
            call = client.start("Evaluate", message.SerializeToString(), metadata_for(message))
            await until(lambda: len(evaluate.requests) == 1)
            call.cancel()
            async with asyncio.timeout(5):
                await evaluate.cancelled.wait()
            hold.set()
            return await client.call("Evaluate")

    after = asyncio.run(scenario())

    assert after.code == grpc.StatusCode.OK
    assert [line["status"] for line in service.log_lines()] == ["CANCELLED", "OK"]


@pytest.mark.parametrize("method", ["Scan", "ScanToolDefinition"])
def test_the_scan_methods_are_not_implemented_yet(method: str) -> None:
    service = Service()

    async def scenario() -> list[Answer]:
        async with service.running() as client:
            planted = proto.ScanRequest(request_id=REQUEST_ID, text=PLANTED).SerializeToString()
            return [await client.send(method, data, ()) for data in (b"", planted)]

    empty, planted = asyncio.run(scenario())

    assert empty.code == planted.code == grpc.StatusCode.UNIMPLEMENTED
    assert empty.details == planted.details != ""
    assert (empty.detail_count, planted.detail_count) == (0, 0)
    assert PLANTED not in planted.wire + service.log_text
    assert [line["status"] for line in service.log_lines()] == ["UNIMPLEMENTED"] * 2


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize(
    "data",
    [b"\xff\xff\xff", b"\x0a\x05ab", b"\x0a\x08PLANTED\xff", b"PLANTED not protobuf", b""],
    ids=["garbage", "cut-text", "bad-utf8", "text", "empty"],
)
def test_refuses_a_message_it_cannot_read(method: str, data: bytes) -> None:
    service = Service()

    answer = service.send(method, data, metadata_for(evaluate_request()))

    assert_refused(answer)
    assert service.evaluate_call.requests == []
    assert service.validate_policy.policies == []
    assert PLANTED not in answer.wire + service.log_text
    line = service.log_line()
    assert (line["status"], line["code"]) == ("INVALID_ARGUMENT", ErrorCode.VALIDATION_FAILED)
    assert str(line["method"]).endswith(method)
    assert "request_id" not in line
    assert "workspace_id" not in line


GOOD: Metadata = (("x-vf-request-id", REQUEST_ID), ("x-vf-workspace-id", WORKSPACE_ID))
BAD_METADATA: dict[str, tuple[Metadata, str]] = {
    "none": ((), "request_id"),
    "no-request-id": (GOOD[1:], "request_id"),
    "no-workspace-id": (GOOD[:1], "workspace_id"),
    "other-request-id": ((("x-vf-request-id", WORKSPACE_B), GOOD[1]), "request_id"),
    "other-workspace-id": ((GOOD[0], ("x-vf-workspace-id", WORKSPACE_B)), "workspace_id"),
    "request-id-twice": ((GOOD[0], *GOOD), "request_id"),
    "workspace-id-twice": ((*GOOD, GOOD[1]), "workspace_id"),
    "second-workspace-differs": ((*GOOD, ("x-vf-workspace-id", WORKSPACE_B)), "workspace_id"),
}


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("case", list(BAD_METADATA))
def test_refuses_metadata_that_is_not_exactly_the_body(method: str, case: str) -> None:
    metadata, unchecked_field = BAD_METADATA[case]
    service = Service()

    if method == "Evaluate":
        answer = service.evaluate(evaluate_request(), metadata)
    else:
        answer = service.validate(validate_request(policy_rule()), metadata)

    assert_refused(answer)
    assert service.evaluate_call.requests == []
    assert service.validate_policy.policies == []
    assert unchecked_field not in service.log_line()


def test_ignores_other_metadata() -> None:
    extra = (("x-vf-service-token", "token"), ("traceparent", "00-abc-def-01"))

    answer = Service().evaluate(evaluate_request(), (*GOOD, *extra))

    assert answer.code == grpc.StatusCode.OK


BAD_UUIDS = {
    "empty": "",
    "text": PLANTED,
    "upper-case": "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
    "no-hyphens": "a" * 32,
    "braces": "{aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa}",
    "urn": "urn:uuid:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "not-hex": "gggggggg-gggg-4ggg-8ggg-gggggggggggg",
    "one-short": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa",
    "leading-space": " aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
}
TRAILING_NEWLINE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\n"

type Change = Callable[[proto.EvaluateRequest, str], None]

ID_FIELDS: dict[str, Change] = {
    "policy_version_id": lambda m, value: setattr(m.policy, "policy_version_id", value),
    "agent_id": lambda m, value: setattr(m.agent, "id", value),
    "tool_id": lambda m, value: setattr(m.tool_call, "tool_id", value),
    "upstream_id": lambda m, value: setattr(m.tool_call, "upstream_id", value),
}


@pytest.mark.parametrize("field", list(ID_FIELDS))
@pytest.mark.parametrize(
    "value",
    [*BAD_UUIDS.values(), TRAILING_NEWLINE],
    ids=[*BAD_UUIDS, "trailing-newline"],
)
def test_refuses_an_id_that_is_not_a_lower_case_uuid(field: str, value: str) -> None:
    message = evaluate_request()
    ID_FIELDS[field](message, value)
    service = Service()

    answer = service.evaluate(message)

    assert_refused(answer)
    assert service.evaluate_call.requests == []
    assert PLANTED not in answer.wire + service.log_text


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("field", ["request_id", "workspace_id"])
@pytest.mark.parametrize("value", list(BAD_UUIDS.values()), ids=list(BAD_UUIDS))
def test_refuses_a_bad_request_or_workspace_id_even_when_the_metadata_agrees(
    method: str, field: str, value: str
) -> None:
    evaluation = evaluate_request()
    validation = validate_request(policy_rule())
    message = evaluation if method == "Evaluate" else validation
    setattr(message, field, value)
    # A header value cannot start with a space, so that case keeps the clean one.
    metadata = GOOD if value != value.strip() else metadata_for(message)
    service = Service()

    if method == "Evaluate":
        answer = service.evaluate(evaluation, metadata)
    else:
        answer = service.validate(validation, metadata)

    assert_refused(answer)
    assert service.evaluate_call.requests == []
    assert service.validate_policy.policies == []
    assert field not in service.log_line()
    assert PLANTED not in answer.wire + service.log_text


@pytest.mark.parametrize("field", ["request_id", "workspace_id"])
def test_refuses_a_body_id_with_a_trailing_newline(field: str) -> None:
    message = evaluate_request()
    setattr(message, field, getattr(message, field) + "\n")
    service = Service()

    answer = service.evaluate(message, GOOD)

    assert_refused(answer)
    assert service.evaluate_call.requests == []


def test_accepts_a_uuid_of_any_version() -> None:
    message = evaluate_request()
    message.tool_call.tool_id = "0190a0b0-1234-7abc-9def-0123456789ab"

    assert Service().evaluate(message).code == grpc.StatusCode.OK


def unknown_mode(message: proto.EvaluateRequest) -> None:
    # Field 3 as a varint: the only type-clean way to set a number the enum does not know.
    message.MergeFromString(bytes([0x18, 99]))


def unknown_environment(message: proto.EvaluateRequest) -> None:
    message.agent.MergeFromString(bytes([0x18, 99]))


BAD_REQUESTS: dict[str, Callable[[proto.EvaluateRequest], None]] = {
    "unset-mode": lambda m: m.ClearField("mode"),
    "unknown-mode": unknown_mode,
    "unset-environment": lambda m: m.agent.ClearField("environment"),
    "unknown-environment": unknown_environment,
    "no-agent": lambda m: m.ClearField("agent"),
    "no-tool-call": lambda m: m.ClearField("tool_call"),
    "no-policy": lambda m: m.ClearField("policy"),
    "empty-hash": lambda m: setattr(m.policy, "bundle_hash", b""),
    "hash-of-31-bytes": lambda m: setattr(m.policy, "bundle_hash", b"h" * 31),
    "hash-of-33-bytes": lambda m: setattr(m.policy, "bundle_hash", b"h" * 33),
    "empty-agent-name": lambda m: setattr(m.agent, "name", ""),
    "long-agent-name": lambda m: setattr(m.agent, "name", "a" * 129),
    "empty-tool-name": lambda m: setattr(m.tool_call, "tool_name", ""),
    "long-tool-name": lambda m: setattr(m.tool_call, "tool_name", "a" * 129),
    "empty-upstream-name": lambda m: setattr(m.tool_call, "upstream_name", ""),
    "long-upstream-name": lambda m: setattr(m.tool_call, "upstream_name", "a" * 129),
    "long-session-id": lambda m: setattr(m.session, "id", "a" * 129),
}


@pytest.mark.parametrize("case", list(BAD_REQUESTS))
def test_refuses_a_bad_evaluate_request_before_the_use_case(case: str) -> None:
    message = evaluate_request()
    BAD_REQUESTS[case](message)
    service = Service()

    answer = service.evaluate(message)

    assert_refused(answer)
    assert service.evaluate_call.requests == []
    assert service.log_line()["status"] == "INVALID_ARGUMENT"


def test_accepts_names_and_a_session_id_of_128_characters() -> None:
    message = evaluate_request()
    message.agent.name = message.tool_call.tool_name = "é" * 128
    message.tool_call.upstream_name = message.session.id = "é" * 128

    assert Service().evaluate(message).code == grpc.StatusCode.OK


@pytest.mark.parametrize(
    "change",
    [
        lambda m: m.ClearField("policy_version_no"),
        lambda m: m.ClearField("policy_version_id"),
        lambda m: setattr(m, "policy_version_id", PLANTED),
        lambda m: setattr(m, "policy_version_id", TRAILING_NEWLINE),
    ],
    ids=["version-zero", "no-version-id", "bad-version-id", "version-id-newline"],
)
def test_refuses_a_bad_validate_request_before_the_use_case(
    change: Callable[[proto.ValidatePolicyRequest], None],
) -> None:
    message = validate_request(policy_rule())
    change(message)
    service = Service()

    answer = service.validate(message)

    assert_refused(answer)
    assert service.validate_policy.policies == []
    assert PLANTED not in answer.wire + service.log_text


def test_refuses_501_rules_before_the_use_case() -> None:
    service = Service()

    answer = service.validate(validate_request(*[policy_rule()] * 501))

    assert answer.code == grpc.StatusCode.INVALID_ARGUMENT
    assert answer.reason == ErrorCode.TOO_MANY_RULES
    assert answer.details == fixed_message(PolicyEngineErrors.too_many_rules())
    assert service.validate_policy.policies == []


def test_hands_500_rules_to_the_use_case() -> None:
    service = Service()

    answer = service.validate(validate_request(*[policy_rule()] * 500))

    assert answer.code == grpc.StatusCode.OK
    assert len(service.validate_policy.policies[0].rules) == 500


def received(message: proto.EvaluateRequest) -> EvaluationRequest:
    service = Service()
    assert service.evaluate(message).code == grpc.StatusCode.OK
    return service.evaluate_call.requests[0]


def test_hands_the_call_to_the_use_case_field_by_field() -> None:
    message = evaluate_request(bundle=b"the-bundle", arguments={"amount": 5})
    message.session.read_private = True
    message.tool_call.labels.writes_data = True
    message.tool_call.labels.can_receive_pii = True

    request = received(message)

    assert request == EvaluationRequest(
        workspace_id=WORKSPACE_ID,
        policy_version_id=POLICY_VERSION_ID,
        bundle_hash=BundleHash.of(b"the-bundle"),
        bundle=b"the-bundle",
        call=ToolCall(
            agent=Agent(name="support-agent", environment=AgentEnvironment.STAGING),
            session=Session(id="session-1", read_private=True, read_untrusted=False),
            tool_name="read_ticket",
            upstream_name="helpdesk",
            labels=ToolLabels(
                reads_private=False,
                reads_untrusted=False,
                sends_external=False,
                writes_data=True,
                can_receive_pii=True,
            ),
            arguments_json=b'{"amount": 5}',
        ),
        caller_waits_ms=None,
    )


ALL_RESTRICTED = ToolLabels(
    reads_private=True,
    reads_untrusted=True,
    sends_external=True,
    writes_data=True,
    can_receive_pii=False,
)


@pytest.mark.parametrize(
    "change",
    [
        lambda m: m.tool_call.ClearField("labels"),
        lambda m: m.tool_call.labels.Clear(),
    ],
    ids=["no-labels-message", "empty-labels-message"],
)
def test_an_unset_label_counts_as_true_and_pii_as_false(
    change: Callable[[proto.EvaluateRequest], None],
) -> None:
    message = evaluate_request()
    change(message)

    assert received(message).call.labels == ALL_RESTRICTED


@pytest.mark.parametrize(
    ("change", "session_id"),
    [
        (lambda m: m.ClearField("session"), ""),
        (lambda m: m.session.Clear(), ""),
        (
            lambda m: (
                m.session.ClearField("read_private"),
                m.session.ClearField("read_untrusted"),
            ),
            "session-1",
        ),
    ],
    ids=["no-session-message", "empty-session-message", "unset-flags"],
)
def test_an_unknown_session_counts_as_tainted(
    change: Callable[[proto.EvaluateRequest], object], session_id: str
) -> None:
    message = evaluate_request()
    change(message)

    assert received(message).call.session == Session(session_id, True, True)


ENVIRONMENTS: dict[AgentEnvironment, proto.AgentEnvironment] = {
    AgentEnvironment.PRODUCTION: proto.AGENT_ENVIRONMENT_PRODUCTION,
    AgentEnvironment.STAGING: proto.AGENT_ENVIRONMENT_STAGING,
    AgentEnvironment.DEVELOPMENT: proto.AGENT_ENVIRONMENT_DEVELOPMENT,
}


@pytest.mark.parametrize("environment", list(AgentEnvironment))
def test_maps_every_agent_environment(environment: AgentEnvironment) -> None:
    message = evaluate_request()
    message.agent.environment = ENVIRONMENTS[environment]

    assert received(message).call.agent.environment is environment


def test_passes_the_callers_deadline_and_a_stopwatch_of_its_own() -> None:
    started: list[Stopwatch] = []

    def start() -> Stopwatch:
        started.append(FixedStopwatch())
        return started[-1]

    service = Service(start_stopwatch=start)

    async def scenario() -> None:
        async with service.running() as client:
            await client.evaluate(evaluate_request(), timeout=3)
            await client.evaluate(evaluate_request())

    asyncio.run(scenario())

    with_deadline, without = service.evaluate_call.requests
    assert with_deadline.caller_waits_ms is not None
    # gRPC rounds a deadline up to the next 10 ms.
    assert 1_000 < with_deadline.caller_waits_ms <= 3_010
    assert without.caller_waits_ms is None
    first, second = service.evaluate_call.stopwatches
    assert first is not second
    assert first in started
    assert second in started


def rule(key: str, action: RuleAction) -> Rule:
    return Rule(key, 1, CelRule.build("true"), action, "", "")


def answered(result: EvaluationResult) -> proto.EvaluateResponse:
    return Service(evaluate=RecordingEvaluateCall(result)).evaluate(evaluate_request()).evaluation()


def with_matches(matches: tuple[RuleMatch, ...]) -> EvaluationResult:
    return replace(
        NOTHING_MATCHED, decision=replace(NOTHING_MATCHED.decision, matched_rules=matches)
    )


def test_answers_with_every_field_of_the_result() -> None:
    result = EvaluationResult(
        decision=Decision(
            verdict=Verdict.REQUIRE_APPROVAL,
            reason=DecisionReason.RULE,
            deciding_rule_key="big-refund",
            matched_rules=(
                RuleMatch(rule("big-refund", RuleAction.REQUIRE_APPROVAL), has_failed=False),
                RuleMatch(rule("watch", RuleAction.LOG_ONLY), has_failed=True),
            ),
            approval_route="finance",
            agent_message="Ask first.",
        ),
        detections=(
            Detection(DetectionKind.EMAIL, "/to", DetectionTarget.STRING, 2, 9),
            Detection(DetectionKind.CARD, "/card", DetectionTarget.NUMBER, 0, 0),
        ),
        policy_version_no=7,
    )
    message = evaluate_request(bundle_hash=b"h" * 32)

    response = Service(evaluate=RecordingEvaluateCall(result)).evaluate(message).evaluation()

    assert response == proto.EvaluateResponse(
        verdict=proto.VERDICT_REQUIRE_APPROVAL,
        reason=proto.DECISION_REASON_RULE,
        deciding_rule_key="big-refund",
        matched_rules=[
            proto.RuleMatch(
                rule_key="big-refund", action=policy_bundle_pb2.RULE_ACTION_REQUIRE_APPROVAL
            ),
            proto.RuleMatch(
                rule_key="watch", action=policy_bundle_pb2.RULE_ACTION_LOG_ONLY, failed=True
            ),
        ],
        approval_route="finance",
        agent_message="Ask first.",
        detections=[
            proto.Detection(
                kind=proto.DETECTION_KIND_EMAIL,
                json_pointer="/to",
                target=proto.DETECTION_TARGET_STRING,
                start=2,
                end=9,
            ),
            proto.Detection(
                kind=proto.DETECTION_KIND_CARD,
                json_pointer="/card",
                target=proto.DETECTION_TARGET_NUMBER,
            ),
        ],
        request_id=REQUEST_ID,
        policy_version_id=POLICY_VERSION_ID,
        policy_bundle_hash=b"h" * 32,
        policy_version_no=7,
    )


@pytest.mark.parametrize("verdict", list(Verdict))
def test_maps_every_verdict(verdict: Verdict) -> None:
    decision = replace(NOTHING_MATCHED.decision, verdict=verdict)

    response = answered(replace(NOTHING_MATCHED, decision=decision))

    assert response.verdict == proto.Verdict.Value(f"VERDICT_{verdict.name}")


@pytest.mark.parametrize("reason", list(DecisionReason))
def test_maps_every_decision_reason(reason: DecisionReason) -> None:
    decision = replace(NOTHING_MATCHED.decision, reason=reason)

    response = answered(replace(NOTHING_MATCHED, decision=decision))

    assert response.reason == proto.DecisionReason.Value(f"DECISION_REASON_{reason.name}")


@pytest.mark.parametrize("action", list(RuleAction))
def test_maps_every_rule_action(action: RuleAction) -> None:
    response = answered(with_matches((RuleMatch(rule("one", action), has_failed=False),)))

    expected = policy_bundle_pb2.RuleAction.Value(f"RULE_ACTION_{action.name}")
    assert response.matched_rules[0].action == expected


@pytest.mark.parametrize("kind", list(DetectionKind))
def test_maps_every_detection_kind(kind: DetectionKind) -> None:
    found = (Detection(kind, "/a", DetectionTarget.STRING, 0, 1),)

    response = answered(replace(NOTHING_MATCHED, detections=found))

    assert response.detections[0].kind == proto.DetectionKind.Value(f"DETECTION_KIND_{kind.name}")


@pytest.mark.parametrize("target", list(DetectionTarget))
def test_maps_every_detection_target(target: DetectionTarget) -> None:
    found = (Detection(DetectionKind.EMAIL, "/a", target, 0, 1),)

    response = answered(replace(NOTHING_MATCHED, detections=found))

    expected = proto.DetectionTarget.Value(f"DETECTION_TARGET_{target.name}")
    assert response.detections[0].target == expected


def test_hands_the_rules_to_the_use_case_unchanged_and_in_order() -> None:
    unset = policy_rule(key="unset", action=policy_bundle_pb2.RULE_ACTION_UNSPECIFIED)
    unknown = policy_rule(key="unknown")
    # Field 4 as a varint: the only type-clean way to set a number the enum does not know.
    unknown.MergeFromString(bytes([0x20, 99]))
    second = policy_rule(
        key="zz-first",
        priority=-5,
        expression="args.amount > 1",
        action=policy_bundle_pb2.RULE_ACTION_REQUIRE_APPROVAL,
        approval_route="finance",
        agent_message="Ask first.",
        is_enabled=False,
    )
    service = Service()

    service.validate(validate_request(second, unset, unknown)).validation()

    assert service.validate_policy.policies == [
        PolicyDefinition(
            workspace_id=WORKSPACE_ID,
            policy_version_id=POLICY_VERSION_ID,
            policy_version_no=3,
            rules=(
                RuleDefinition(
                    key="zz-first",
                    priority=-5,
                    expression="args.amount > 1",
                    action=RuleAction.REQUIRE_APPROVAL,
                    approval_route="finance",
                    agent_message="Ask first.",
                    is_enabled=False,
                ),
                RuleDefinition(
                    "unset", 10, 'tool.name == "stripe_refund"', None, "", "", is_enabled=True
                ),
                RuleDefinition(
                    "unknown", 10, 'tool.name == "stripe_refund"', None, "", "", is_enabled=True
                ),
            ),
        )
    ]


def test_answers_a_valid_draft_with_its_bundle_and_warnings() -> None:
    warning = RuleProblem("one", RuleProblemCode.IMPOSSIBLE_VALUE, 2, 5)
    result = ValidationResult((), (warning,), b"bundle", BundleHash.of(b"bundle"))
    service = Service(validate=RecordingValidatePolicy(result))

    response = service.validate(validate_request(policy_rule())).validation()

    assert response == proto.ValidatePolicyResponse(
        valid=True,
        warnings=[
            proto.RuleProblem(
                rule_key="one",
                code=proto.RULE_PROBLEM_CODE_IMPOSSIBLE_VALUE,
                line=2,
                column=5,
                message=PROBLEM_MESSAGES[RuleProblemCode.IMPOSSIBLE_VALUE],
            )
        ],
        compiled_bundle=b"bundle",
        bundle_hash=BundleHash.of(b"bundle").value,
    )


PROBLEM_CODES: dict[RuleProblemCode, proto.RuleProblemCode] = {
    RuleProblemCode.SYNTAX: proto.RULE_PROBLEM_CODE_SYNTAX,
    RuleProblemCode.UNKNOWN_FIELD: proto.RULE_PROBLEM_CODE_UNKNOWN_FIELD,
    RuleProblemCode.UNKNOWN_FUNCTION: proto.RULE_PROBLEM_CODE_UNKNOWN_FUNCTION,
    RuleProblemCode.NOT_BOOLEAN: proto.RULE_PROBLEM_CODE_NOT_BOOLEAN,
    RuleProblemCode.TOO_COMPLEX: proto.RULE_PROBLEM_CODE_TOO_COMPLEX,
    RuleProblemCode.DUPLICATE_KEY: proto.RULE_PROBLEM_CODE_DUPLICATE_KEY,
    RuleProblemCode.INVALID_RULE: proto.RULE_PROBLEM_CODE_INVALID_RULE,
    RuleProblemCode.BUNDLE_TOO_LARGE: proto.RULE_PROBLEM_CODE_BUNDLE_TOO_LARGE,
    RuleProblemCode.UNGUARDED_ARGUMENT: proto.RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT,
    RuleProblemCode.ALLOW_HAS_NO_EFFECT: proto.RULE_PROBLEM_CODE_ALLOW_HAS_NO_EFFECT,
    RuleProblemCode.IMPOSSIBLE_VALUE: proto.RULE_PROBLEM_CODE_IMPOSSIBLE_VALUE,
}


@pytest.mark.parametrize("code", list(RuleProblemCode))
def test_answers_an_invalid_draft_with_every_problem_code(code: RuleProblemCode) -> None:
    result = ValidationResult((RuleProblem("one", code, 1, 3),), ())
    service = Service(validate=RecordingValidatePolicy(result))

    response = service.validate(validate_request(policy_rule())).validation()

    assert response == proto.ValidatePolicyResponse(
        valid=False,
        errors=[
            proto.RuleProblem(
                rule_key="one",
                code=PROBLEM_CODES[code],
                line=1,
                column=3,
                message=PROBLEM_MESSAGES[code],
            )
        ],
    )


@pytest.mark.parametrize(
    ("mode", "name"),
    [
        (proto.EVALUATION_MODE_LIVE, "live"),
        (proto.EVALUATION_MODE_REPLAY, "replay"),
        (proto.EVALUATION_MODE_DRAFT_TEST, "draft_test"),
    ],
)
def test_logs_one_line_about_an_evaluated_call(mode: proto.EvaluationMode, name: str) -> None:
    email = Detection(DetectionKind.EMAIL, f"/{PLANTED}", DetectionTarget.STRING, 0, 1)
    decision = Decision(
        Verdict.BLOCK, DecisionReason.RULE, "block-refunds", (), "", f"{PLANTED}-message"
    )
    result = EvaluationResult(decision, (email, email), 3)
    service = Service(evaluate=RecordingEvaluateCall(result))
    message = evaluate_request(
        bundle=b"the-bundle",
        tool_name=f"{PLANTED}_tool",
        arguments={PLANTED: f"{PLANTED}-argument"},
    )
    message.mode = mode

    service.evaluate(message).evaluation()

    line = service.log_line()
    duration = line.pop("duration_ms")
    assert isinstance(duration, (int, float))
    assert duration >= 0
    assert str(line.pop("method")).endswith("Evaluate")
    for added in ("msg", "service", "level", "time"):
        line.pop(added)
    assert line == {
        "status": "OK",
        "request_id": REQUEST_ID,
        "workspace_id": WORKSPACE_ID,
        "mode": name,
        "policy_version_id": POLICY_VERSION_ID,
        "arguments_bytes": len(message.tool_call.arguments_json),
        "bundle_bytes": len(b"the-bundle"),
        "verdict": "block",
        "reason": "rule",
        "rule_key": "block-refunds",
        "detection_counts": {"email": 2},
    }
    assert PLANTED not in service.log_text


def test_logs_what_was_asked_when_the_use_case_fails() -> None:
    service = failing("Evaluate", PolicyEngineErrors.policy_version_unknown())

    service.evaluate(evaluate_request())

    line = service.log_line()
    assert (line["mode"], line["policy_version_id"]) == ("live", POLICY_VERSION_ID)
    assert (line["arguments_bytes"], line["bundle_bytes"]) == (2, 0)
    assert "verdict" not in line


def test_logs_one_line_about_a_validated_draft() -> None:
    result = ValidationResult(
        (RuleProblem("one", RuleProblemCode.SYNTAX, 1, 1),),
        (
            RuleProblem("two", RuleProblemCode.ALLOW_HAS_NO_EFFECT),
            RuleProblem("two", RuleProblemCode.IMPOSSIBLE_VALUE),
        ),
    )
    service = Service(validate=RecordingValidatePolicy(result))

    service.validate(validate_request(policy_rule(expression=PLANTED), policy_rule()))

    line = service.log_line()
    assert str(line["method"]).endswith("ValidatePolicy")
    assert line["status"] == "OK"
    assert "duration_ms" in line
    assert "code" not in line
    assert (line["request_id"], line["workspace_id"]) == (REQUEST_ID, WORKSPACE_ID)
    assert line["policy_version_id"] == POLICY_VERSION_ID
    assert (line["rule_count"], line["problem_count"]) == (2, 3)
    assert PLANTED not in service.log_text


def real_service(start_stopwatch: Callable[[], Stopwatch] = MonotonicStopwatch) -> Service:
    codec = ProtobufBundleCodec()
    return Service(
        evaluate=EvaluateCallUseCase(InMemoryCompiledPolicyRepository(), codec),
        validate=ValidatePolicyUseCase(codec),
        start_stopwatch=start_stopwatch,
    )


def bundle_of(*rules: RuleDefinition) -> bytes:
    policy = PolicyDefinition(WORKSPACE_ID, POLICY_VERSION_ID, 3, rules)
    return ProtobufBundleCodec().encode(policy)


def block_refunds(expression: str = 'tool.name == "stripe_refund"') -> RuleDefinition:
    return RuleDefinition(
        "block-refunds", 10, expression, RuleAction.BLOCK, "", "", is_enabled=True
    )


def test_asks_for_an_unknown_policy_and_answers_when_the_bundle_comes_along() -> None:
    service = real_service()
    bundle = bundle_of(block_refunds())
    first = evaluate_request(tool_name="stripe_refund", bundle_hash=BundleHash.of(bundle).value)
    second = evaluate_request(tool_name="stripe_refund", bundle=bundle)

    async def scenario() -> list[Answer]:
        async with service.running() as client:
            return [await client.evaluate(message) for message in (first, second, first)]

    unknown, sent, remembered = asyncio.run(scenario())

    assert unknown.code == grpc.StatusCode.NOT_FOUND
    assert unknown.reason == ErrorCode.POLICY_VERSION_UNKNOWN
    assert sent.evaluation().verdict == proto.VERDICT_BLOCK
    assert remembered.evaluation().verdict == proto.VERDICT_BLOCK


def test_a_policy_from_validation_is_accepted_by_evaluate_and_blocks() -> None:
    service = real_service()

    async def scenario() -> tuple[proto.ValidatePolicyResponse, Answer]:
        async with service.running() as client:
            draft = (await client.validate(validate_request(policy_rule()))).validation()
            message = evaluate_request(
                tool_name="stripe_refund",
                bundle=draft.compiled_bundle,
                bundle_hash=draft.bundle_hash,
            )
            return draft, await client.evaluate(message)

    draft, answer = asyncio.run(scenario())

    response = answer.evaluation()
    assert draft.valid
    assert response.verdict == proto.VERDICT_BLOCK
    assert response.deciding_rule_key == "block-refunds"
    assert response.policy_version_no == 3


def test_never_uses_the_cached_policy_of_workspace_a_for_workspace_b() -> None:
    service = real_service()
    bundle = bundle_of(block_refunds())
    bundle_hash = BundleHash.of(bundle).value

    async def scenario() -> list[Answer]:
        async with service.running() as client:
            return [
                await client.evaluate(evaluate_request(bundle=bundle)),
                await client.evaluate(
                    evaluate_request(workspace_id=WORKSPACE_B, bundle_hash=bundle_hash)
                ),
                await client.evaluate(evaluate_request(workspace_id=WORKSPACE_B, bundle=bundle)),
            ]

    owner, by_hash, with_bundle = asyncio.run(scenario())

    assert owner.code == grpc.StatusCode.OK
    assert by_hash.code == grpc.StatusCode.NOT_FOUND
    assert_refused(with_bundle)


@pytest.mark.parametrize(
    ("expression", "verdict"),
    [
        ('tool.name == "read_ticket"', proto.VERDICT_BLOCK),
        ("args.missing > 1", proto.VERDICT_BLOCK),
        ('tool.name == "stripe_refund"', proto.VERDICT_ALLOW),
    ],
    ids=["rule-matches", "rule-fails", "rule-does-not-match"],
)
def test_allows_only_when_the_policy_allows(expression: str, verdict: proto.Verdict) -> None:
    message = evaluate_request(bundle=bundle_of(block_refunds(expression)))

    response = real_service().evaluate(message).evaluation()

    assert response.verdict == verdict


@pytest.mark.parametrize(
    ("arguments_json", "status", "code"),
    [
        (b"[1]", grpc.StatusCode.INVALID_ARGUMENT, ErrorCode.VALIDATION_FAILED),
        (b'{"a":1,"a":2}', grpc.StatusCode.INVALID_ARGUMENT, ErrorCode.VALIDATION_FAILED),
        (
            b'{"a":"' + b"x" * (256 * 1024) + b'"}',
            grpc.StatusCode.RESOURCE_EXHAUSTED,
            ErrorCode.PAYLOAD_TOO_LARGE,
        ),
    ],
    ids=["not-an-object", "duplicate-key", "over-256-kib"],
)
def test_gives_no_verdict_for_arguments_it_refuses(
    arguments_json: bytes, status: grpc.StatusCode, code: ErrorCode
) -> None:
    message = evaluate_request(bundle=bundle_of())
    message.tool_call.arguments_json = arguments_json

    answer = real_service().evaluate(message)

    assert (answer.code, answer.reason, answer.body) == (status, code, b"")


def test_gives_no_verdict_when_the_time_budget_is_used_up() -> None:
    service = real_service(start_stopwatch=lambda: FixedStopwatch(1_000.0))

    answer = service.evaluate(evaluate_request(bundle=bundle_of()))

    assert answer.code == grpc.StatusCode.DEADLINE_EXCEEDED
    assert answer.reason == ErrorCode.DEPENDENCY_UNAVAILABLE
    assert answer.body == b""
    assert "verdict" not in service.log_line()


PLANTED_ARGUMENTS = {
    "note": f"{PLANTED}-argument",
    f"{PLANTED}-key": "value",
    f"{PLANTED}@example.com": f"{PLANTED}@example.org",
}
GOOD_EXPRESSION = f'args.note == "{PLANTED}-argument" && args.note != "{PLANTED}-expression"'
BROKEN_EXPRESSION = f'args.note == "{PLANTED}-expression" &&'


@pytest.mark.parametrize(
    ("expression", "status"),
    [(GOOD_EXPRESSION, "OK"), (BROKEN_EXPRESSION, "INVALID_ARGUMENT")],
    ids=["rule-runs", "rule-does-not-compile"],
)
def test_no_log_line_or_status_holds_what_the_call_or_the_policy_says(
    expression: str, status: str
) -> None:
    service = real_service()
    blocking = RuleDefinition(
        "planted-rule",
        1,
        expression,
        RuleAction.BLOCK,
        "",
        f"{PLANTED}-message",
        is_enabled=True,
    )
    evaluation = evaluate_request(
        bundle=bundle_of(blocking), tool_name=f"{PLANTED}_tool", arguments=PLANTED_ARGUMENTS
    )
    draft = validate_request(policy_rule(expression=expression, agent_message=f"{PLANTED}-message"))

    async def scenario() -> list[Answer]:
        async with service.running() as client:
            return [await client.evaluate(evaluation), await client.validate(draft)]

    evaluated, validated = asyncio.run(scenario())

    assert evaluated.code.name == status
    assert validated.validation().valid == (status == "OK")
    assert PLANTED not in evaluated.wire + validated.wire + service.log_text
    assert not any(PLANTED in problem.message for problem in validated.validation().errors)
    assert len(service.log_lines()) == 2
