import pytest
from google.protobuf.message import DecodeError
from vetoflux.policy.v1 import policy_engine_pb2, policy_engine_pb2_grpc

SESSION_FLAGS = ("read_private", "read_untrusted")
TOOL_LABELS = ("reads_private", "reads_untrusted", "sends_external", "writes_data")
METHODS = {"Evaluate", "Scan", "ValidatePolicy", "ScanToolDefinition"}


def test_unset_session_flags_stay_unset_after_a_round_trip() -> None:
    sent = policy_engine_pb2.SessionContext(id="session-1")

    received = policy_engine_pb2.SessionContext.FromString(sent.SerializeToString())

    for flag in SESSION_FLAGS:
        assert not sent.HasField(flag)
        assert not received.HasField(flag)


def test_session_flags_set_to_false_are_not_read_as_unset() -> None:
    sent = policy_engine_pb2.SessionContext(read_private=False, read_untrusted=False)

    received = policy_engine_pb2.SessionContext.FromString(sent.SerializeToString())

    for flag in SESSION_FLAGS:
        assert sent.HasField(flag)
        assert received.HasField(flag)
    assert received.read_private is False
    assert received.read_untrusted is False


def test_unset_tool_labels_stay_unset_after_a_round_trip() -> None:
    sent = policy_engine_pb2.ToolLabels()

    received = policy_engine_pb2.ToolLabels.FromString(sent.SerializeToString())

    for label in TOOL_LABELS:
        assert not sent.HasField(label)
        assert not received.HasField(label)


def test_tool_labels_set_to_false_are_not_read_as_unset() -> None:
    sent = policy_engine_pb2.ToolLabels(
        reads_private=False, reads_untrusted=False, sends_external=False, writes_data=False
    )

    received = policy_engine_pb2.ToolLabels.FromString(sent.SerializeToString())

    for label in TOOL_LABELS:
        assert received.HasField(label)
    assert received.reads_private is False
    assert received.reads_untrusted is False
    assert received.sends_external is False
    assert received.writes_data is False


def test_an_empty_response_is_unspecified_never_allow() -> None:
    received = policy_engine_pb2.EvaluateResponse.FromString(b"")

    assert received.verdict == policy_engine_pb2.VERDICT_UNSPECIFIED
    assert received.verdict != policy_engine_pb2.VERDICT_ALLOW


def test_an_unknown_verdict_number_survives_parsing_and_is_no_known_verdict() -> None:
    received = policy_engine_pb2.EvaluateResponse.FromString(b"\x08\x63")

    assert received.verdict == 99
    assert received.verdict not in policy_engine_pb2.Verdict.values()


@pytest.mark.parametrize(
    "data",
    [b"\x08", b"\x22\x05ab", b"\xff\xff\xff"],
    ids=["truncated-varint", "length-past-the-end", "unfinished-tag"],
)
def test_malformed_bytes_raise_decode_error(data: bytes) -> None:
    with pytest.raises(DecodeError):
        policy_engine_pb2.EvaluateResponse.FromString(data)


def test_allow_is_serialised_to_the_bytes_the_typescript_side_reads() -> None:
    response = policy_engine_pb2.EvaluateResponse(verdict=policy_engine_pb2.VERDICT_ALLOW)

    assert response.SerializeToString() == b"\x08\x01"


def test_the_service_has_its_full_name_and_exactly_four_methods() -> None:
    service = policy_engine_pb2.DESCRIPTOR.services_by_name["PolicyEngine"]

    assert service.full_name == "vetoflux.policy.v1.PolicyEngine"
    assert {method.name for method in service.methods} == METHODS


def test_the_grpc_servicer_offers_the_four_methods() -> None:
    servicer = vars(policy_engine_pb2_grpc.PolicyEngineServicer)

    assert {name for name in servicer if not name.startswith("_")} == METHODS
