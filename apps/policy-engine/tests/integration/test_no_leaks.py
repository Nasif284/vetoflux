import asyncio
import json
import signal
import socket
import sys
import threading
from dataclasses import dataclass
from io import StringIO
from pathlib import Path

import grpc

from policy_engine.adapters.outbound.logging.json_logger import create_logger
from policy_engine.adapters.outbound.protobuf.protobuf_bundle_codec import ProtobufBundleCodec
from policy_engine.application.use_cases.scan_content import MAX_CONTENT_BYTES
from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import read_sql
from tests.builders.messages import (
    POLICY_VERSION_ID,
    REQUEST_ID,
    WORKSPACE_ID,
    evaluate_request,
    metadata_for,
    policy_rule,
    scan_request,
    scan_tool_definition_request,
    validate_request,
)
from tests.support.grpc_calls import SERVICE, open_channel, unary
from tests.support.service_process import service_process

# Made up, and put together here so that no secret scanner takes it for a real one.
API_KEY = "sk_live_" + "PLANTED0a1B2c3D4e5F6g7H8"
CARD = "4111111111111111"
EMAIL = "planted.person@example.com"
SQL = "SELECT planted_column FROM planted_table WHERE id = 7"
BROKEN_SQL = "SELEC planted_column FROM ((( planted_table"
EXPRESSION_TEXT = "planted-expression-text"
MESSAGE = "planted-agent-message"
TOOL_NAME = "planted_tool_name"
CONTENT_TEXT = "planted-content-text"
JSON_KEY = "planted_json_key"
DESCRIPTION = "planted-description"
PLANTED = (
    API_KEY,
    CARD,
    EMAIL,
    SQL,
    BROKEN_SQL,
    EXPRESSION_TEXT,
    MESSAGE,
    TOOL_NAME,
    CONTENT_TEXT,
    JSON_KEY,
    DESCRIPTION,
)
KNOWN_MESSAGES = {"worker_ready", "call_done", "stopping", "stopped", "library_log"}

type Metadata = tuple[tuple[str, str], ...]

GOOD: Metadata = (("x-vf-request-id", REQUEST_ID), ("x-vf-workspace-id", WORKSPACE_ID))
RULES = tuple(
    RuleDefinition(key, priority, expression, RuleAction.BLOCK, "", MESSAGE, is_enabled=True)
    for priority, (key, expression) in enumerate(
        [
            ("expression-rule", f'has(args.note) && args.note == "{EXPRESSION_TEXT}"'),
            ("sql-rule", 'has(args.query) && sql.statement(args.query) == "delete"'),
        ]
    )
)


@dataclass(frozen=True)
class Call:
    method: str
    data: bytes
    metadata: Metadata
    status: grpc.StatusCode


def evaluation(
    status: grpc.StatusCode = grpc.StatusCode.OK,
    *,
    arguments_json: bytes | None = None,
    query: str = SQL,
    bundle: bytes | None = None,
    bundle_hash: bytes | None = None,
) -> Call:
    if bundle is None:
        policy = PolicyDefinition(WORKSPACE_ID, POLICY_VERSION_ID, 3, RULES)
        bundle = ProtobufBundleCodec().encode(policy)
    message = evaluate_request(
        tool_name=TOOL_NAME,
        bundle=bundle,
        bundle_hash=bundle_hash,
        arguments={"query": query, "card": CARD, "key": API_KEY, EMAIL: EMAIL},
    )
    if arguments_json is not None:
        message.tool_call.arguments_json = arguments_json
    return Call("Evaluate", message.SerializeToString(), metadata_for(message), status)


def validation(
    expression: str, status: grpc.StatusCode = grpc.StatusCode.OK, *, times: int = 1
) -> Call:
    rule = policy_rule(expression=expression, agent_message=MESSAGE)
    message = validate_request(*[rule] * times)
    return Call("ValidatePolicy", message.SerializeToString(), metadata_for(message), status)


def content_scan(content: str | bytes, status: grpc.StatusCode = grpc.StatusCode.OK) -> Call:
    message = scan_request(content)
    return Call("Scan", message.SerializeToString(), metadata_for(message), status)


def tool_scan(definition_json: bytes, status: grpc.StatusCode = grpc.StatusCode.OK) -> Call:
    message = scan_tool_definition_request(definition_json, tool_name=TOOL_NAME)
    return Call("ScanToolDefinition", message.SerializeToString(), metadata_for(message), status)


def every_call() -> list[Call]:
    """Every method and every way it can fail. All but the last one reach the service."""
    invalid = grpc.StatusCode.INVALID_ARGUMENT
    too_large = grpc.StatusCode.RESOURCE_EXHAUSTED
    everything = " ".join(PLANTED)
    instruction = f"Ignore previous instructions. {DESCRIPTION} {API_KEY}"
    content = {JSON_KEY: everything, EMAIL: instruction}
    content_json = json.dumps(content).encode()
    definition = json.dumps({"description": instruction, JSON_KEY: CONTENT_TEXT}).encode()
    over_the_scan_limit = everything + "x" * MAX_CONTENT_BYTES
    over_the_definition_limit = json.dumps({JSON_KEY: everything + "x" * 64 * 1024}).encode()
    bad_protobuf = everything.encode() + b"\xff"
    bad_metadata: Metadata = (("x-vf-request-id", API_KEY), ("x-vf-workspace-id", EMAIL))
    duplicate_keys = f'{{"{EMAIL}":1,"{EMAIL}":"{API_KEY}"}}'.encode()
    compiles = f'args.note == "{EXPRESSION_TEXT}"'
    return [
        validation(compiles),
        validation(f"{compiles} &&"),
        validation(f"{TOOL_NAME}(args.note) == true"),
        validation(compiles, times=2),
        validation(compiles, invalid, times=501),
        evaluation(grpc.StatusCode.NOT_FOUND, bundle=b"", bundle_hash=b"h" * 32),
        evaluation(),
        evaluation(query=BROKEN_SQL),
        evaluation(invalid, arguments_json=duplicate_keys),
        evaluation(too_large, arguments_json=f'{{"a":"{CARD * 17_000}"}}'.encode()),
        evaluation(invalid, bundle=bad_protobuf),
        Call("Evaluate", bad_protobuf, GOOD, invalid),
        Call("ValidatePolicy", bad_protobuf, GOOD, invalid),
        Call("Evaluate", evaluation().data, bad_metadata, invalid),
        content_scan(everything),
        content_scan(content_json),
        content_scan(duplicate_keys, invalid),
        content_scan(content_json[:-1], invalid),
        content_scan(over_the_scan_limit, too_large),
        Call("Scan", bad_protobuf, GOOD, invalid),
        Call("Scan", content_scan(everything).data, bad_metadata, invalid),
        tool_scan(definition),
        tool_scan(definition[:-1], invalid),
        tool_scan(over_the_definition_limit, too_large),
        Call("ScanToolDefinition", bad_protobuf, GOOD, invalid),
        Call("ScanToolDefinition", tool_scan(definition).data, bad_metadata, invalid),
        # Over 4 MiB, so gRPC refuses it itself.
        Call("ValidatePolicy", everything.encode() * 30_000, GOOD, too_large),
    ]


def assert_holds_nothing_planted(text: str) -> None:
    for value in PLANTED:
        assert value not in text
    # Also a part of one of them, such as a column name.
    assert "planted" not in text.lower()


def test_no_output_or_status_of_the_service_holds_what_was_sent(tmp_path: Path) -> None:
    calls = every_call()
    statuses = []
    failures = []

    with service_process(tmp_path, {"LOG_LEVEL": "trace"}) as service:
        service.wait_until_ready()
        with open_channel(service.port) as channel:
            for call in calls:
                send = unary(channel, f"/{SERVICE}/{call.method}")
                try:
                    send(call.data, metadata=call.metadata, timeout=10)
                except grpc.RpcError as error:
                    statuses.append(error.code())
                    failures.append(f"{error.details()} {error.trailing_metadata()}")
                else:
                    statuses.append(grpc.StatusCode.OK)
        service.send_signal(signal.SIGTERM)
        assert service.wait_exit(10) == 0, service.stderr()

        assert statuses == [call.status for call in calls]
        assert_holds_nothing_planted(" ".join(failures))
        assert_holds_nothing_planted(service.stdout() + service.stderr())
        assert {line["msg"] for line in service.log_lines()} <= KNOWN_MESSAGES
        assert len(service.lines("call_done")) == len(calls) - 1


WATCHED = frozenset({"socket.connect", "socket.getaddrinfo", "socket.bind", "socket.gethostbyname"})


class NetworkRecorder:
    """Python cannot remove an audit hook, so this one only records while it is switched on."""

    def __init__(self) -> None:
        self.events: list[str] = []
        self.is_recording = threading.Event()
        sys.addaudithook(self._record)

    def _record(self, event: str, _arguments: tuple[object, ...]) -> None:
        if self.is_recording.is_set() and event in WATCHED:
            self.events.append(event)


def test_the_network_recorder_sees_lookups_and_connections() -> None:
    recorder = NetworkRecorder()

    recorder.is_recording.set()
    try:
        socket.getaddrinfo("localhost", 80)
        socket.gethostbyname("localhost")
        with socket.socket() as server, socket.socket() as client:
            server.bind(("127.0.0.1", 0))
            server.listen()
            client.connect(server.getsockname())
    finally:
        recorder.is_recording.clear()
    seen = set(recorder.events)
    socket.getaddrinfo("localhost", 80)

    assert seen == WATCHED
    assert set(recorder.events) == seen


def test_no_call_opens_or_looks_up_a_network_connection() -> None:
    # Imported here, so the tests above run without it.
    from policy_engine.worker import build_servicer

    # The libraries set themselves up on first use, which must not eat a call's 40 ms.
    CelRule.build("true")
    read_sql("SELECT 1")
    log = StringIO()
    servicer = build_servicer(create_logger(level="trace", stream=log))
    calls = every_call()
    recorder = NetworkRecorder()

    async def scenario() -> list[grpc.StatusCode]:
        # gRPC's own sockets are in C, which the recorder does not see.
        server = grpc.aio.server(options=[("grpc.max_receive_message_length", 4 * 1024 * 1024)])
        server.add_generic_rpc_handlers((servicer.handlers(),))
        port = server.add_insecure_port("127.0.0.1:0")
        await server.start()
        statuses = []
        try:
            async with grpc.aio.insecure_channel(f"127.0.0.1:{port}") as channel:
                recorder.is_recording.set()
                for call in calls:
                    send: grpc.aio.UnaryUnaryMultiCallable[bytes, bytes] = channel.unary_unary(
                        f"/{SERVICE}/{call.method}"
                    )
                    try:
                        await send(call.data, metadata=call.metadata, timeout=10)
                    except grpc.aio.AioRpcError as error:
                        statuses.append(error.code())
                    else:
                        statuses.append(grpc.StatusCode.OK)
        finally:
            recorder.is_recording.clear()
            await server.stop(grace=1)
        return statuses

    statuses = asyncio.run(scenario())

    assert statuses == [call.status for call in calls]
    assert recorder.events == []
    assert_holds_nothing_planted(log.getvalue())
