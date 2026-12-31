import asyncio
from collections import Counter
from collections.abc import Awaitable, Callable

import grpc
from google.protobuf.message import DecodeError, Message
from structlog.typing import FilteringBoundLogger
from vetoflux.policy.v1 import policy_engine_pb2

from policy_engine.adapters.inbound.grpc.call_metadata import check_metadata
from policy_engine.adapters.inbound.grpc.error_mapper import (
    TOO_MANY_CALLS,
    UNEXPECTED,
    to_status,
)
from policy_engine.adapters.inbound.grpc.mappers import (
    read_evaluate_request,
    read_scan_request,
    read_scan_tool_definition_request,
    read_validate_policy_request,
    to_content,
    to_evaluate_response,
    to_evaluation_request,
    to_policy_definition,
    to_scan_response,
    to_scan_tool_definition_response,
    to_tool_definition,
    to_validate_policy_response,
)
from policy_engine.adapters.inbound.grpc.request_log import RequestLog
from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.evaluate_call import EvaluateCall
from policy_engine.application.ports.use_cases.scan_content import ScanContent
from policy_engine.application.ports.use_cases.scan_tool_definition import ScanToolDefinition
from policy_engine.application.ports.use_cases.validate_policy import ValidatePolicy
from policy_engine.domain.entities.policy_definition import MAX_RULES
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors

SERVICE = "vetoflux.policy.v1.PolicyEngine"

type Context = grpc.aio.ServicerContext[bytes, bytes]
type Handler = grpc.RpcMethodHandler[bytes, bytes]
type Answer = Callable[[bytes, Context, Stopwatch, RequestLog], Awaitable[Message]]


class PolicyServicer:
    """Answers the gRPC calls. Whatever goes wrong is an error status, never a verdict."""

    def __init__(
        self,
        *,
        evaluate_call: EvaluateCall,
        validate_policy: ValidatePolicy,
        scan_content: ScanContent,
        scan_tool_definition: ScanToolDefinition,
        start_stopwatch: Callable[[], Stopwatch],
        logger: FilteringBoundLogger,
        max_open_calls: int = 100,
    ) -> None:
        self._evaluate_call = evaluate_call
        self._validate_policy = validate_policy
        self._scan_content = scan_content
        self._scan_tool_definition = scan_tool_definition
        self._start_stopwatch = start_stopwatch
        self._logger = logger
        self._max_open_calls = max_open_calls
        self._open_calls = 0

    def handlers(self) -> grpc.GenericRpcHandler:
        answers: dict[str, Answer] = {
            "Evaluate": self._evaluate,
            "ValidatePolicy": self._validate,
            "Scan": self._scan,
            "ScanToolDefinition": self._scan_tool,
        }
        methods = {name: self._handler(name, answer) for name, answer in answers.items()}
        return grpc.method_handlers_generic_handler(SERVICE, methods)

    def _handler(self, method: str, answer: Answer) -> Handler:
        async def handle(body: bytes, context: Context) -> bytes:
            return await self._handle(method, answer, body, context)

        # Security: no deserializer, because gRPC sends the text of an error in it to the caller.
        return grpc.unary_unary_rpc_method_handler(handle)

    async def _handle(self, method: str, answer: Answer, body: bytes, context: Context) -> bytes:
        stopwatch = self._start_stopwatch()
        log = RequestLog(self._logger, method, stopwatch)
        if self._open_calls >= self._max_open_calls:
            status = TOO_MANY_CALLS
            log.add(code=ErrorCode.DEPENDENCY_UNAVAILABLE.value)
        else:
            self._open_calls += 1
            try:
                response = await answer(body, context, stopwatch, log)
                data = response.SerializeToString()
                log.write("OK")
                return data
            except DomainError as error:
                status = to_status(error)
                log.add(code=error.code.value)
            except Exception as error:
                # Security: caught here, because gRPC would send its text to the caller.
                status = UNEXPECTED
                log.add(code=ErrorCode.INTERNAL.value, error=type(error).__name__)
            except asyncio.CancelledError:
                log.write("CANCELLED")
                raise
            finally:
                self._open_calls -= 1
        log.write(status.code.name)
        await context.abort_with_status(status)

    async def _evaluate(
        self, body: bytes, context: Context, stopwatch: Stopwatch, log: RequestLog
    ) -> Message:
        waits_ms = _caller_waits_ms(context)
        request = read_evaluate_request(_parse(policy_engine_pb2.EvaluateRequest, body))
        check_metadata(context, request)
        log.add(
            request_id=request.request_id,
            workspace_id=request.workspace_id,
            mode=request.mode,
            policy_version_id=request.policy_version_id,
            arguments_bytes=len(request.arguments_json),
            bundle_bytes=len(request.bundle),
        )
        result = await self._evaluate_call.execute(
            to_evaluation_request(request, waits_ms), stopwatch
        )
        response = to_evaluate_response(request, result)
        log.add(
            verdict=result.decision.verdict.value,
            reason=result.decision.reason.value,
            rule_key=result.decision.deciding_rule_key,
            detection_counts=Counter(found.kind.value for found in result.detections),
        )
        return response

    async def _validate(
        self, body: bytes, context: Context, stopwatch: Stopwatch, log: RequestLog
    ) -> Message:
        message = _parse(policy_engine_pb2.ValidatePolicyRequest, body)
        request = read_validate_policy_request(message)
        check_metadata(context, request)
        log.add(
            request_id=request.request_id,
            workspace_id=request.workspace_id,
            policy_version_id=request.policy_version_id,
            rule_count=len(message.rules),
        )
        # Security: before the rules are read, because 4 MiB can hold two million empty ones.
        if len(message.rules) > MAX_RULES:
            raise PolicyEngineErrors.too_many_rules()
        policy = to_policy_definition(request, message)
        result = await self._validate_policy.execute(policy, stopwatch)
        log.add(problem_count=len(result.errors) + len(result.warnings))
        return to_validate_policy_response(result)

    async def _scan(
        self, body: bytes, context: Context, stopwatch: Stopwatch, log: RequestLog
    ) -> Message:
        waits_ms = _caller_waits_ms(context)
        request = read_scan_request(_parse(policy_engine_pb2.ScanRequest, body))
        check_metadata(context, request)
        content = request.content_json or (request.content_text or "").encode()
        log.add(
            request_id=request.request_id,
            workspace_id=request.workspace_id,
            direction=request.direction,
            content_bytes=len(content),
        )
        result = await self._scan_content.execute(to_content(request, waits_ms), stopwatch)
        response = to_scan_response(request, result)
        log.add(detection_counts=Counter(found.kind.value for found in result.detections))
        return response

    async def _scan_tool(
        self, body: bytes, context: Context, stopwatch: Stopwatch, log: RequestLog
    ) -> Message:
        message = _parse(policy_engine_pb2.ScanToolDefinitionRequest, body)
        request = read_scan_tool_definition_request(message)
        check_metadata(context, request)
        log.add(
            request_id=request.request_id,
            workspace_id=request.workspace_id,
            content_bytes=len(request.definition_json),
        )
        result = await self._scan_tool_definition.execute(to_tool_definition(request), stopwatch)
        log.add(finding_counts=Counter(found.kind.value for found in result.findings))
        return to_scan_tool_definition_response(result)


def _caller_waits_ms(context: Context) -> float | None:
    # None when the caller set no deadline, whatever the type stubs say.
    waits_s: float | None = context.time_remaining()
    return None if waits_s is None else waits_s * 1000


def _parse[Request: Message](kind: type[Request], body: bytes) -> Request:
    try:
        return kind.FromString(body)
    except DecodeError:
        # Raised below, so the error does not carry this one along.
        pass
    raise PolicyEngineErrors.validation_failed()
