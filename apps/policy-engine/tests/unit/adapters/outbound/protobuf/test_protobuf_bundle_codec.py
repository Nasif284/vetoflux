import asyncio
import hashlib

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from vetoflux.policy.v1 import policy_bundle_pb2

from policy_engine.adapters.outbound.protobuf import protobuf_bundle_codec
from policy_engine.adapters.outbound.protobuf.protobuf_bundle_codec import ProtobufBundleCodec
from policy_engine.application.ports.services.bundle_codec import BundleCodec
from policy_engine.application.ports.use_cases.evaluate_call import EvaluationResult
from policy_engine.application.ports.use_cases.validate_policy import ValidationResult
from policy_engine.application.use_cases.evaluate_call import EvaluateCallUseCase
from policy_engine.application.use_cases.validate_policy import ValidatePolicyUseCase
from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.verdict import Verdict
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import read_sql
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from tests.builders.call import evaluation_request, tool_call
from tests.builders.policy import policy_definition, rule_definition
from tests.fakes.repositories.in_memory_compiled_policy_repository import (
    InMemoryCompiledPolicyRepository,
)
from tests.fakes.services.fixed_stopwatch import FixedStopwatch

WORKSPACE_B = "33333333-3333-4333-8333-333333333333"

GOLDEN_POLICY = policy_definition(
    rule_definition(
        key="big-refund",
        priority=10,
        expression="args.amount > 1000",
        action=RuleAction.REQUIRE_APPROVAL,
        approval_route="finance",
        agent_message="Ask first.",
    )
)
# Made with the generated classes, not with the codec.
GOLDEN_BYTES = bytes.fromhex(
    "0801"
    "122431313131313131312d313131312d343131312d383131312d313131313131313131313131"
    "1a2432323232323232322d323232322d343232322d383232322d323232323232323232323232"
    "2003"
    "2a3b0a0a6269672d726566756e64100a1a12617267732e616d6f756e74203e203130303020032a07"
    "66696e616e6365320a41736b2066697273742e3801"
)
GOLDEN_SHA256 = "fe447f05b1a3bafe5eb2c4394a467d655881247df215e5ec3714e1ad592bbd0f"

# The libraries set themselves up on first use, which must not eat a test's 40 ms.
CelRule.build("true")
read_sql("SELECT 1")


def message_of(bundle: bytes) -> policy_bundle_pb2.PolicyBundle:
    return policy_bundle_pb2.PolicyBundle.FromString(bundle)


def with_format_version(version: int) -> bytes:
    message = message_of(GOLDEN_BYTES)
    message.format_version = version
    return message.SerializeToString()


def with_action_number(bundle: bytes, number: int) -> bytes:
    message = message_of(bundle)
    # Field 4 as a varint: the only type-clean way to set a number the enum does not know.
    message.rules[0].MergeFromString(bytes([0x20, number]))
    return message.SerializeToString()


def refusal(bundle: bytes) -> DomainError:
    codec: BundleCodec = ProtobufBundleCodec()
    with pytest.raises(DomainError) as caught:
        codec.decode(bundle)
    return caught.value


@pytest.mark.parametrize(
    "bundle",
    [
        b"",
        b"\x08",
        b"\x00",
        b"\x0f",
        b"\x12\x05ab",
        b"\xff\xff\xff",
        GOLDEN_BYTES[:-1],
        b"\x08\x01\x12\x08PLANTED\xff",
        b"\x08\x01\x2a\x0a\x1a\x08PLANTED\xfe",
        b"PLANTED not protobuf",
    ],
    ids=[
        "empty",
        "cut-varint",
        "field-zero",
        "wire-type-7",
        "cut-text",
        "garbage",
        "cut-bundle",
        "bad-utf8-workspace",
        "bad-utf8-expression",
        "text",
    ],
)
def test_refuses_bytes_it_cannot_read_and_shows_none_of_them(bundle: bytes) -> None:
    error = refusal(bundle)

    assert error.code == ErrorCode.VALIDATION_FAILED
    assert (error.__context__, error.__cause__) == (None, None)
    assert "PLANTED" not in f"{error}{error!r}{vars(error)}"


@pytest.mark.parametrize(
    "bundle",
    [
        with_format_version(0),
        with_format_version(2),
        with_format_version(2**32 - 1),
        b"\x12\x07PLANTED",
    ],
    ids=["unset", "two", "largest", "only-a-workspace"],
)
def test_refuses_every_format_version_but_1(bundle: bytes) -> None:
    error = refusal(bundle)

    assert error.code == ErrorCode.VALIDATION_FAILED
    assert (error.__context__, error.__cause__) == (None, None)
    assert "PLANTED" not in f"{error}{error!r}{vars(error)}"


@pytest.mark.parametrize("number", [0, 5, 99], ids=["unspecified", "next", "unknown"])
def test_an_unset_or_unknown_action_is_read_as_none(number: int) -> None:
    decoded = ProtobufBundleCodec().decode(with_action_number(GOLDEN_BYTES, number))

    assert decoded.rules[0].action is None


def test_ignores_unknown_fields_in_the_bundle_and_in_a_rule() -> None:
    # Field 100, length-delimited.
    unknown = b"\xa2\x06\x03new"
    message = message_of(GOLDEN_BYTES)
    message.rules[0].MergeFromString(unknown)

    decoded = ProtobufBundleCodec().decode(message.SerializeToString() + unknown)

    assert decoded == GOLDEN_POLICY


def test_encodes_one_small_policy_to_exactly_these_bytes() -> None:
    codec: BundleCodec = ProtobufBundleCodec()

    bundle = codec.encode(GOLDEN_POLICY)

    assert bundle.hex() == GOLDEN_BYTES.hex()
    assert hashlib.sha256(bundle).hexdigest() == GOLDEN_SHA256
    assert codec.decode(GOLDEN_BYTES) == GOLDEN_POLICY


def test_writes_format_version_1() -> None:
    bundle = ProtobufBundleCodec().encode(policy_definition())

    assert message_of(bundle).format_version == 1


TEXTS = st.text(max_size=20)
RULES = st.builds(
    RuleDefinition,
    key=TEXTS,
    priority=st.integers(min_value=-(2**31), max_value=2**31 - 1),
    expression=TEXTS,
    action=st.sampled_from([*RuleAction, None]),
    approval_route=TEXTS,
    agent_message=TEXTS,
    is_enabled=st.booleans(),
)
POLICIES = st.builds(
    PolicyDefinition,
    workspace_id=TEXTS,
    policy_version_id=TEXTS,
    policy_version_no=st.integers(min_value=0, max_value=2**32 - 1),
    rules=st.lists(RULES, max_size=5).map(tuple),
)


@settings(deadline=None)
@given(policy=POLICIES)
def test_decoding_what_was_encoded_gives_the_same_policy(policy: PolicyDefinition) -> None:
    bundle = ProtobufBundleCodec().encode(policy)

    assert ProtobufBundleCodec().decode(bundle) == policy
    assert ProtobufBundleCodec().encode(policy) == bundle


def validated(policy: PolicyDefinition) -> ValidationResult:
    use_case = ValidatePolicyUseCase(codec=ProtobufBundleCodec())
    result = asyncio.run(use_case.execute(policy, FixedStopwatch()))
    assert result.is_valid
    return result


def evaluated(bundle: bytes) -> EvaluationResult:
    """A call of the first workspace that brings this bundle, with the hash that fits it."""
    request = evaluation_request(
        policy_definition(),
        bundle=bundle,
        bundle_hash=BundleHash.of(bundle),
        call=tool_call(tool_name="stripe_refund"),
    )
    use_case = EvaluateCallUseCase(
        policies=InMemoryCompiledPolicyRepository(), codec=ProtobufBundleCodec()
    )
    return asyncio.run(use_case.execute(request, FixedStopwatch()))


def refused_code(bundle: bytes) -> ErrorCode:
    with pytest.raises(DomainError) as caught:
        evaluated(bundle)
    return caught.value.code


@pytest.mark.parametrize(
    "bundle",
    [
        with_format_version(2),
        with_action_number(GOLDEN_BYTES, 99),
        with_action_number(GOLDEN_BYTES, 0),
    ],
    ids=["format-2", "unknown-action", "unset-action"],
)
def test_evaluate_refuses_a_bundle_it_must_not_trust(bundle: bytes) -> None:
    assert refused_code(bundle) == ErrorCode.VALIDATION_FAILED


def test_evaluate_refuses_a_bundle_of_another_workspace() -> None:
    result = validated(policy_definition(rule_definition(), workspace_id=WORKSPACE_B))

    assert refused_code(result.bundle) == ErrorCode.VALIDATION_FAILED


def test_evaluate_accepts_a_bundle_from_validation() -> None:
    result = validated(policy_definition(rule_definition()))

    decision = evaluated(result.bundle).decision

    assert (decision.verdict, decision.deciding_rule_key) == (Verdict.BLOCK, "block-refunds")
    assert result.bundle_hash == BundleHash.of(result.bundle)


def test_the_same_rules_in_another_order_give_the_same_bytes() -> None:
    first = rule_definition(key="aa", priority=2)
    second = rule_definition(key="bb", priority=1)
    third = rule_definition(key="cc", priority=1)

    one = validated(policy_definition(first, second, third))
    other = validated(policy_definition(third, first, second))

    assert one.bundle == other.bundle
    assert one.bundle_hash == other.bundle_hash


def test_refuses_too_many_rules_before_it_reads_them(monkeypatch: pytest.MonkeyPatch) -> None:
    read: list[object] = []
    monkeypatch.setattr(protobuf_bundle_codec, "_from_proto", read.append)
    bundle = policy_bundle_pb2.PolicyBundle(format_version=1)
    for _ in range(501):
        bundle.rules.add()

    with pytest.raises(DomainError) as caught:
        ProtobufBundleCodec().decode(bundle.SerializeToString())

    assert caught.value.code is ErrorCode.VALIDATION_FAILED
    assert read == []
