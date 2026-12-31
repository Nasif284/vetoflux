from enum import StrEnum
from typing import Protocol

import pytest
from vetoflux.policy.v1 import policy_bundle_pb2, policy_engine_pb2

from policy_engine.domain.enums.agent_environment import AgentEnvironment
from policy_engine.domain.enums.decision_reason import DecisionReason
from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.enums.tool_finding import (
    FindingSeverity,
    SuggestionConfidence,
    ToolFindingKind,
)
from policy_engine.domain.enums.verdict import Verdict


class ProtoEnum(Protocol):
    def keys(self) -> list[str]: ...


ENUMS: list[tuple[type[StrEnum], ProtoEnum, str]] = [
    (Verdict, policy_engine_pb2.Verdict, "VERDICT_"),
    (AgentEnvironment, policy_engine_pb2.AgentEnvironment, "AGENT_ENVIRONMENT_"),
    (RuleAction, policy_bundle_pb2.RuleAction, "RULE_ACTION_"),
    (DecisionReason, policy_engine_pb2.DecisionReason, "DECISION_REASON_"),
    (DetectionKind, policy_engine_pb2.DetectionKind, "DETECTION_KIND_"),
    (DetectionTarget, policy_engine_pb2.DetectionTarget, "DETECTION_TARGET_"),
    (RuleProblemCode, policy_engine_pb2.RuleProblemCode, "RULE_PROBLEM_CODE_"),
    (ToolFindingKind, policy_engine_pb2.ToolFindingKind, "TOOL_FINDING_KIND_"),
    (FindingSeverity, policy_engine_pb2.FindingSeverity, "FINDING_SEVERITY_"),
    (SuggestionConfidence, policy_engine_pb2.SuggestionConfidence, "SUGGESTION_CONFIDENCE_"),
]
IDS = [enum.__name__ for enum, _, _ in ENUMS]


@pytest.mark.parametrize(("enum", "proto", "prefix"), ENUMS, ids=IDS)
def test_has_exactly_the_values_of_the_contract_without_unspecified(
    enum: type[StrEnum], proto: ProtoEnum, prefix: str
) -> None:
    expected = {name.removeprefix(prefix) for name in proto.keys()} - {"UNSPECIFIED"}

    assert set(enum.__members__) == expected


@pytest.mark.parametrize("enum", [enum for enum, _, _ in ENUMS], ids=IDS)
def test_every_value_is_the_member_name_in_lower_case(enum: type[StrEnum]) -> None:
    for name, member in enum.__members__.items():
        assert member.value == name.lower()
