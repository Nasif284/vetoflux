from dataclasses import replace
from functools import partial

from policy_engine.application.ports.services.bundle_codec import BundleCodec
from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.validate_policy import ValidationResult
from policy_engine.application.use_cases.build_turns import BuildTurns
from policy_engine.domain.entities.policy_definition import (
    MAX_BUNDLE_BYTES,
    MAX_RULES,
    PolicyDefinition,
    RuleDefinition,
)
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services.rule_compiler import compile_rule
from policy_engine.domain.services.sample_calls import answers_samples
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from policy_engine.domain.value_objects.rule_problem import RuleProblem

# S4 waits 5 s.
TIME_BUDGET_MS = 4_000


class ValidatePolicyUseCase:
    """Checks the rules of a draft and packs them into the bundle that S4 publishes."""

    def __init__(self, codec: BundleCodec) -> None:
        self._codec = codec
        self._turns = BuildTurns()

    async def execute(self, policy: PolicyDefinition, stopwatch: Stopwatch) -> ValidationResult:
        if len(policy.rules) > MAX_RULES:
            raise PolicyEngineErrors.too_many_rules()
        enabled = [rule for rule in policy.rules if rule.is_enabled]
        errors: list[RuleProblem] = []
        warnings: list[RuleProblem] = []
        seen_keys: set[str] = set()
        for rule in enabled:
            if stopwatch.elapsed_ms() >= TIME_BUDGET_MS:
                raise PolicyEngineErrors.time_budget_used_up()
            if rule.key in seen_keys:
                errors.append(RuleProblem(rule.key, RuleProblemCode.DUPLICATE_KEY))
            else:
                await self._turns.run(partial(_check_rule, rule, errors, warnings))
            seen_keys.add(rule.key)
        if errors:
            return ValidationResult(tuple(errors), tuple(warnings))
        return self._pack(policy, enabled, tuple(warnings))

    def _pack(
        self,
        policy: PolicyDefinition,
        enabled: list[RuleDefinition],
        warnings: tuple[RuleProblem, ...],
    ) -> ValidationResult:
        ordered = sorted(enabled, key=lambda rule: (rule.priority, rule.key))
        bundle = self._codec.encode(replace(policy, rules=tuple(ordered)))
        if len(bundle) > MAX_BUNDLE_BYTES:
            too_large = RuleProblem("", RuleProblemCode.BUNDLE_TOO_LARGE)
            return ValidationResult((too_large,), warnings)
        return ValidationResult((), warnings, bundle, BundleHash.of(bundle))


def _check_rule(
    definition: RuleDefinition, errors: list[RuleProblem], warnings: list[RuleProblem]
) -> None:
    try:
        rule = compile_rule(definition)
    except RuleRefused as refused:
        errors.append(RuleProblem(definition.key, refused.code, refused.line, refused.column))
        return
    if not answers_samples(rule.condition):
        if rule.condition.reads_arguments:
            warnings.append(RuleProblem(rule.key, RuleProblemCode.UNGUARDED_ARGUMENT))
        else:
            # Nothing the agent sends can change this, so the rule would block call after call.
            errors.append(RuleProblem(rule.key, RuleProblemCode.NOT_BOOLEAN))
    if rule.condition.impossible_value:
        line, column = rule.condition.impossible_value
        warnings.append(RuleProblem(rule.key, RuleProblemCode.IMPOSSIBLE_VALUE, line, column))
    if rule.action is RuleAction.ALLOW:
        warnings.append(RuleProblem(rule.key, RuleProblemCode.ALLOW_HAS_NO_EFFECT))
