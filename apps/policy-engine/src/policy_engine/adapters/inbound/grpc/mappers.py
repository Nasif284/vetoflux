from enum import StrEnum

from vetoflux.policy.v1 import policy_bundle_pb2, policy_engine_pb2

from policy_engine.adapters.inbound.grpc.schemas.evaluate_request import EvaluateRequestSchema
from policy_engine.adapters.inbound.grpc.schemas.fields import check
from policy_engine.adapters.inbound.grpc.schemas.scan_request import ScanRequestSchema
from policy_engine.adapters.inbound.grpc.schemas.scan_tool_definition_request import (
    ScanToolDefinitionRequestSchema,
)
from policy_engine.adapters.inbound.grpc.schemas.validate_policy_request import (
    ValidatePolicyRequestSchema,
)
from policy_engine.application.ports.use_cases.evaluate_call import (
    EvaluationRequest,
    EvaluationResult,
)
from policy_engine.application.ports.use_cases.scan_content import ContentScan, ContentToScan
from policy_engine.application.ports.use_cases.scan_tool_definition import (
    ToolDefinitionScan,
    ToolDefinitionToScan,
)
from policy_engine.application.ports.use_cases.validate_policy import ValidationResult
from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.entities.tool_call import Agent, Session, ToolCall, ToolLabels
from policy_engine.domain.enums.agent_environment import AgentEnvironment
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from policy_engine.domain.value_objects.detection import Detection
from policy_engine.domain.value_objects.rule_problem import RuleProblem
from policy_engine.domain.value_objects.tool_finding import ToolFinding

ENVIRONMENTS = {
    policy_engine_pb2.AgentEnvironment.Value(f"AGENT_ENVIRONMENT_{item.name}"): item
    for item in AgentEnvironment
}
ACTIONS = {
    policy_bundle_pb2.RuleAction.Value(f"RULE_ACTION_{item.name}"): item for item in RuleAction
}
# Only written to the log. It never changes the verdict.
MODES = {
    policy_engine_pb2.EVALUATION_MODE_LIVE: "live",
    policy_engine_pb2.EVALUATION_MODE_REPLAY: "replay",
    policy_engine_pb2.EVALUATION_MODE_DRAFT_TEST: "draft_test",
}
# Only written to the log. It never changes what is found.
DIRECTIONS = {
    policy_engine_pb2.SCAN_DIRECTION_TOOL_RESULT: "tool_result",
    policy_engine_pb2.SCAN_DIRECTION_LLM_PROMPT: "llm_prompt",
    policy_engine_pb2.SCAN_DIRECTION_LLM_RESPONSE: "llm_response",
}
# Security: fixed texts, so an answer never quotes a rule or a library's message.
PROBLEM_MESSAGES = {
    RuleProblemCode.SYNTAX: "The expression is not valid CEL.",
    RuleProblemCode.UNKNOWN_FIELD: "The expression uses a field that does not exist.",
    RuleProblemCode.UNKNOWN_FUNCTION: "The expression uses a function that is not allowed.",
    RuleProblemCode.NOT_BOOLEAN: "The expression must always give true or false.",
    RuleProblemCode.TOO_COMPLEX: "The expression is too long or too complex.",
    RuleProblemCode.DUPLICATE_KEY: "Another rule has the same key.",
    RuleProblemCode.INVALID_RULE: "The key, action, approval route or message is not valid.",
    RuleProblemCode.BUNDLE_TOO_LARGE: "The rules together are too large.",
    RuleProblemCode.UNGUARDED_ARGUMENT: (
        "The rule can block calls that do not have this argument. Check it with has() first."
    ),
    RuleProblemCode.ALLOW_HAS_NO_EFFECT: (
        "An allow rule cannot lift a block. A call that matches no rule is allowed anyway."
    ),
    RuleProblemCode.IMPOSSIBLE_VALUE: (
        "The expression compares with a value that never occurs, so this part never matches."
    ),
}


def read_evaluate_request(message: policy_engine_pb2.EvaluateRequest) -> EvaluateRequestSchema:
    # A missing policy, agent or call reads as empty fields, which the schema refuses.
    session, tool = message.session, message.tool_call
    labels = tool.labels
    return check(
        EvaluateRequestSchema,
        request_id=message.request_id,
        workspace_id=message.workspace_id,
        mode=MODES.get(message.mode),
        policy_version_id=message.policy.policy_version_id,
        bundle_hash=message.policy.bundle_hash,
        bundle=message.policy.bundle,
        agent_id=message.agent.id,
        agent_name=message.agent.name,
        agent_environment=ENVIRONMENTS.get(message.agent.environment),
        session_id=session.id,
        read_private=session.read_private if session.HasField("read_private") else None,
        read_untrusted=session.read_untrusted if session.HasField("read_untrusted") else None,
        tool_id=tool.tool_id,
        tool_name=tool.tool_name,
        upstream_id=tool.upstream_id,
        upstream_name=tool.upstream_name,
        reads_private=labels.reads_private if labels.HasField("reads_private") else None,
        reads_untrusted=labels.reads_untrusted if labels.HasField("reads_untrusted") else None,
        sends_external=labels.sends_external if labels.HasField("sends_external") else None,
        writes_data=labels.writes_data if labels.HasField("writes_data") else None,
        can_receive_pii=labels.can_receive_pii,
        arguments_json=tool.arguments_json,
    )


def to_evaluation_request(
    request: EvaluateRequestSchema, caller_waits_ms: float | None
) -> EvaluationRequest:
    return EvaluationRequest(
        workspace_id=request.workspace_id,
        policy_version_id=request.policy_version_id,
        bundle_hash=BundleHash(request.bundle_hash),
        bundle=request.bundle,
        call=ToolCall(
            agent=Agent(request.agent_name, request.agent_environment),
            session=Session.from_request(
                session_id=request.session_id,
                read_private=request.read_private,
                read_untrusted=request.read_untrusted,
            ),
            tool_name=request.tool_name,
            upstream_name=request.upstream_name,
            labels=ToolLabels.from_request(
                reads_private=request.reads_private,
                reads_untrusted=request.reads_untrusted,
                sends_external=request.sends_external,
                writes_data=request.writes_data,
                can_receive_pii=request.can_receive_pii,
            ),
            arguments_json=request.arguments_json,
        ),
        caller_waits_ms=caller_waits_ms,
    )


def to_evaluate_response(
    request: EvaluateRequestSchema, result: EvaluationResult
) -> policy_engine_pb2.EvaluateResponse:
    decision = result.decision
    return policy_engine_pb2.EvaluateResponse(
        verdict=_name("VERDICT", decision.verdict),
        reason=_name("DECISION_REASON", decision.reason),
        deciding_rule_key=decision.deciding_rule_key,
        matched_rules=[
            policy_engine_pb2.RuleMatch(
                rule_key=match.rule.key,
                action=_name("RULE_ACTION", match.rule.action),
                failed=match.has_failed,
            )
            for match in decision.matched_rules
        ],
        approval_route=decision.approval_route,
        agent_message=decision.agent_message,
        detections=[_to_detection(detection) for detection in result.detections],
        request_id=request.request_id,
        policy_version_id=request.policy_version_id,
        policy_bundle_hash=request.bundle_hash,
        policy_version_no=result.policy_version_no,
    )


def read_validate_policy_request(
    message: policy_engine_pb2.ValidatePolicyRequest,
) -> ValidatePolicyRequestSchema:
    return check(
        ValidatePolicyRequestSchema,
        request_id=message.request_id,
        workspace_id=message.workspace_id,
        policy_version_id=message.policy_version_id,
        policy_version_no=message.policy_version_no,
    )


def to_policy_definition(
    request: ValidatePolicyRequestSchema, message: policy_engine_pb2.ValidatePolicyRequest
) -> PolicyDefinition:
    return PolicyDefinition(
        workspace_id=request.workspace_id,
        policy_version_id=request.policy_version_id,
        policy_version_no=request.policy_version_no,
        rules=tuple(_to_rule(rule) for rule in message.rules),
    )


def to_validate_policy_response(
    result: ValidationResult,
) -> policy_engine_pb2.ValidatePolicyResponse:
    return policy_engine_pb2.ValidatePolicyResponse(
        valid=result.is_valid,
        errors=[_to_problem(problem) for problem in result.errors],
        warnings=[_to_problem(problem) for problem in result.warnings],
        compiled_bundle=result.bundle,
        bundle_hash=result.bundle_hash.value if result.bundle_hash else b"",
    )


def read_scan_request(message: policy_engine_pb2.ScanRequest) -> ScanRequestSchema:
    return check(
        ScanRequestSchema,
        request_id=message.request_id,
        workspace_id=message.workspace_id,
        direction=DIRECTIONS.get(message.direction),
        content_json=message.json if message.HasField("json") else None,
        content_text=message.text if message.HasField("text") else None,
    )


def to_content(request: ScanRequestSchema, caller_waits_ms: float | None) -> ContentToScan:
    return ContentToScan(
        json=request.content_json, text=request.content_text, caller_waits_ms=caller_waits_ms
    )


def to_scan_response(
    request: ScanRequestSchema, result: ContentScan
) -> policy_engine_pb2.ScanResponse:
    return policy_engine_pb2.ScanResponse(
        detections=[_to_detection(detection) for detection in result.detections],
        scanned_bytes=result.scanned_bytes,
        request_id=request.request_id,
    )


def read_scan_tool_definition_request(
    message: policy_engine_pb2.ScanToolDefinitionRequest,
) -> ScanToolDefinitionRequestSchema:
    return check(
        ScanToolDefinitionRequestSchema,
        request_id=message.request_id,
        workspace_id=message.workspace_id,
        tool_name=message.tool_name,
        definition_json=message.definition_json,
    )


def to_tool_definition(request: ScanToolDefinitionRequestSchema) -> ToolDefinitionToScan:
    return ToolDefinitionToScan(request.tool_name, request.definition_json)


def to_scan_tool_definition_response(
    result: ToolDefinitionScan,
) -> policy_engine_pb2.ScanToolDefinitionResponse:
    labels = result.suggested_labels
    return policy_engine_pb2.ScanToolDefinitionResponse(
        findings=[_to_finding(finding) for finding in result.findings],
        suggested_labels=policy_engine_pb2.LabelSuggestion(
            reads_private=labels.reads_private,
            reads_untrusted=labels.reads_untrusted,
            sends_external=labels.sends_external,
            writes_data=labels.writes_data,
            confidence=_name("SUGGESTION_CONFIDENCE", labels.confidence),
        ),
    )


def _to_rule(rule: policy_bundle_pb2.PolicyRule) -> RuleDefinition:
    return RuleDefinition(
        key=rule.key,
        priority=rule.priority,
        expression=rule.expression,
        # None for an unset or unknown action, which the rule compiler refuses.
        action=ACTIONS.get(rule.action),
        approval_route=rule.approval_route,
        agent_message=rule.agent_message,
        is_enabled=rule.is_enabled,
    )


def _to_problem(problem: RuleProblem) -> policy_engine_pb2.RuleProblem:
    return policy_engine_pb2.RuleProblem(
        rule_key=problem.rule_key,
        code=_name("RULE_PROBLEM_CODE", problem.code),
        line=problem.line,
        column=problem.column,
        message=PROBLEM_MESSAGES[problem.code],
    )


def _to_detection(detection: Detection) -> policy_engine_pb2.Detection:
    return policy_engine_pb2.Detection(
        kind=_name("DETECTION_KIND", detection.kind),
        json_pointer=detection.json_pointer,
        target=_name("DETECTION_TARGET", detection.target),
        start=detection.start,
        end=detection.end,
    )


def _to_finding(finding: ToolFinding) -> policy_engine_pb2.ToolFinding:
    return policy_engine_pb2.ToolFinding(
        kind=_name("TOOL_FINDING_KIND", finding.kind),
        severity=_name("FINDING_SEVERITY", finding.severity),
        json_pointer=finding.json_pointer,
        excerpt=finding.excerpt,
    )


def _name(prefix: str, value: StrEnum) -> str:
    """The value's name in the contract. A test keeps both lists equal."""
    return f"{prefix}_{value.name}"
