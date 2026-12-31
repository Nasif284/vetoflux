from policy_engine.application.ports.repositories.compiled_policy_repository import (
    CompiledPolicyRepository,
)
from policy_engine.application.ports.services.bundle_codec import BundleCodec
from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.evaluate_call import (
    EvaluationRequest,
    EvaluationResult,
)
from policy_engine.application.use_cases.policy_loader import PolicyLoader
from policy_engine.application.use_cases.time_budget import TimeBudget
from policy_engine.domain.entities.decision import RuleMatch
from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.services.argument_scan import scan_arguments
from policy_engine.domain.services.call_facts import build_facts
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.decision_rules import check_rule, decide
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.services.taint_check import is_tainted_send
from policy_engine.domain.value_objects.json_document import ARGUMENT_LIMITS, JsonDocument

# S1 waits 50 ms.
TIME_BUDGET_MS = 40.0


class EvaluateCallUseCase:
    """Decides about one tool call. Every way out except the last line is an error: a block."""

    def __init__(self, policies: CompiledPolicyRepository, codec: BundleCodec) -> None:
        self._loader = PolicyLoader(policies, codec)

    async def execute(self, request: EvaluationRequest, stopwatch: Stopwatch) -> EvaluationResult:
        if not request.policy_version_id:
            raise PolicyEngineErrors.validation_failed()
        budget = TimeBudget(stopwatch, _limit_ms(request.caller_waits_ms))
        # Each step is short but cannot be stopped, so the time is checked in between.
        budget.left_ms()
        policy = await self._loader.load(request, budget)
        budget.left_ms()
        document = JsonDocument.parse(request.call.arguments_json, ARGUMENT_LIMITS)
        budget.left_ms()
        found = scan_arguments(document.root, budget.left_ms)
        budget.left_ms()
        facts = build_facts(request.call, document.root, found.kinds)
        matches = _run_rules(policy.rules, facts, budget)
        is_tainted = is_tainted_send(request.call.labels, request.call.session)
        decision = decide(matches, is_tainted=is_tainted)
        budget.left_ms()
        return EvaluationResult(decision, found.detections, policy.policy_version_no)


def _limit_ms(caller_waits_ms: float | None) -> float:
    return TIME_BUDGET_MS if caller_waits_ms is None else min(TIME_BUDGET_MS, caller_waits_ms)


def _run_rules(rules: tuple[Rule, ...], facts: CallFacts, budget: TimeBudget) -> list[RuleMatch]:
    """Runs them all, because the audit record names every rule that matched."""
    sql = SqlGuard()
    matches = []
    for rule in rules:
        budget.left_ms()
        match = check_rule(rule, facts, sql)
        if match:
            matches.append(match)
    return matches
