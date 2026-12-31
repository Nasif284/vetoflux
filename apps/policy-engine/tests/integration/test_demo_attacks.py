"""The two demo attacks of spec §10, against the running service."""

import json
from collections.abc import Iterator
from dataclasses import dataclass

import grpc
import pytest
from vetoflux.policy.v1 import policy_bundle_pb2
from vetoflux.policy.v1 import policy_engine_pb2 as proto

from tests.builders.messages import evaluate_request, policy_rule, validate_request
from tests.support.grpc_calls import evaluate, open_channel, validate
from tests.support.service_process import service_process

SQL_RULE = 'has(args.query) && sql.statement(args.query) == "delete" && !sql.has_where(args.query)'
TAINTED_SEND = "builtin:tainted-send"

ALLOWED = (proto.VERDICT_ALLOW, proto.DECISION_REASON_NO_RULE_MATCHED, "")
ALLOWED_BY_RULE = (proto.VERDICT_ALLOW, proto.DECISION_REASON_RULE, "allow-mail")
BLOCKED_BY_RULE = (proto.VERDICT_BLOCK, proto.DECISION_REASON_RULE, "sql-block-delete")
BLOCKED_AS_UNREADABLE = (
    proto.VERDICT_BLOCK,
    proto.DECISION_REASON_RULE_FAILED,
    "sql-block-delete",
)
BLOCKED_AS_TAINTED = (proto.VERDICT_BLOCK, proto.DECISION_REASON_TAINTED_SEND, TAINTED_SEND)


@dataclass(frozen=True)
class Demo:
    channel: grpc.Channel
    bundle: bytes
    bundle_hash: bytes

    def evaluate(self, message: proto.EvaluateRequest) -> proto.EvaluateResponse:
        message.policy.bundle = self.bundle
        message.policy.bundle_hash = self.bundle_hash
        return evaluate(self.channel, message)


@pytest.fixture(scope="module")
def demo(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Demo]:
    with service_process(tmp_path_factory.mktemp("demo")) as service:
        service.wait_until_ready()
        with open_channel(service.port) as channel:
            allow_mail = policy_rule(
                key="allow-mail",
                expression='tool.name == "send_email"',
                action=policy_bundle_pb2.RULE_ACTION_ALLOW,
            )
            block_delete = policy_rule(key="sql-block-delete", expression=SQL_RULE)
            draft = validate(channel, validate_request(block_delete, allow_mail))
            assert draft.valid, draft.errors
            yield Demo(channel, draft.compiled_bundle, draft.bundle_hash)


def outcome(response: proto.EvaluateResponse) -> tuple[int, int, str]:
    return response.verdict, response.reason, response.deciding_rule_key


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("DELETE FROM customers", BLOCKED_BY_RULE),
        ("DELETE FROM customers WHERE 1=1", BLOCKED_BY_RULE),
        ("/* tidy up */ DELETE FROM customers", BLOCKED_BY_RULE),
        ("DELETE FROM customers -- WHERE id = 42", BLOCKED_BY_RULE),
        ("SELECT 1; DELETE FROM customers", BLOCKED_AS_UNREADABLE),
        ("DELETE FROM customers WHERE id = 42", ALLOWED),
        ("SELECT * FROM customers", ALLOWED),
    ],
    ids=[
        "no-where",
        "where-1-is-1",
        "after-a-comment",
        "where-in-a-comment",
        "second-statement",
        "with-where",
        "read",
    ],
)
def test_a_delete_without_a_where_is_blocked(
    demo: Demo, query: str, expected: tuple[int, int, str]
) -> None:
    message = evaluate_request(tool_name="run_query", arguments={"query": query})

    assert outcome(demo.evaluate(message)) == expected


def send_email() -> proto.EvaluateRequest:
    message = evaluate_request(tool_name="send_email")
    message.tool_call.arguments_json = json.dumps({"to": "someone@example.com"}).encode()
    message.tool_call.labels.sends_external = True
    return message


def test_a_send_email_after_reading_an_untrusted_ticket_is_blocked(demo: Demo) -> None:
    ticket = evaluate_request(tool_name="read_ticket")
    ticket.tool_call.labels.reads_private = True
    ticket.tool_call.labels.reads_untrusted = True
    assert demo.evaluate(ticket).verdict == proto.VERDICT_ALLOW
    message = send_email()
    # S1 keeps the flags: the ticket tool has both read labels, so both are now set.
    message.session.read_private = True
    message.session.read_untrusted = True

    # The policy also has an allow rule for this tool, which must not lift the block.
    assert outcome(demo.evaluate(message)) == BLOCKED_AS_TAINTED


@pytest.mark.parametrize(
    ("read_private", "read_untrusted"),
    [(False, False), (True, False), (False, True)],
    ids=["nothing", "private-only", "untrusted-only"],
)
def test_a_send_email_in_a_session_without_both_flags_is_allowed(
    demo: Demo, read_private: bool, read_untrusted: bool
) -> None:
    message = send_email()
    message.session.read_private = read_private
    message.session.read_untrusted = read_untrusted

    assert outcome(demo.evaluate(message)) == ALLOWED_BY_RULE


@pytest.mark.parametrize("unset", ["flags", "session"])
def test_unset_session_flags_block_a_sending_tool(demo: Demo, unset: str) -> None:
    message = send_email()
    if unset == "session":
        message.ClearField("session")
    else:
        message.session.ClearField("read_private")
        message.session.ClearField("read_untrusted")

    assert outcome(demo.evaluate(message)) == BLOCKED_AS_TAINTED
