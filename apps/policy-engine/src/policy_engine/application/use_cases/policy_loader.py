import asyncio
from functools import partial

from policy_engine.application.ports.repositories.compiled_policy_repository import (
    CompiledPolicyRepository,
)
from policy_engine.application.ports.services.bundle_codec import BundleCodec
from policy_engine.application.ports.use_cases.evaluate_call import EvaluationRequest
from policy_engine.application.use_cases.build_turns import BuildTurns
from policy_engine.application.use_cases.time_budget import TimeBudget
from policy_engine.domain.entities.compiled_policy import CompiledPolicy
from policy_engine.domain.entities.policy_definition import (
    MAX_BUNDLE_BYTES,
    MAX_RULES,
    PolicyDefinition,
    RuleDefinition,
)
from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services.rule_compiler import compile_rule
from policy_engine.domain.value_objects.bundle_hash import BundleHash

# Security: a build outlives its call, so the limit on open calls does not bound builds.
MAX_BUILDS = 20

type PolicyKey = tuple[str, BundleHash]


class PolicyLoader:
    """Finds the policy of a call in memory, or builds it from the bundle the caller sent."""

    def __init__(self, policies: CompiledPolicyRepository, codec: BundleCodec) -> None:
        self._policies = policies
        self._codec = codec
        self._builds: dict[PolicyKey, asyncio.Task[CompiledPolicy]] = {}
        self._turns = BuildTurns()

    async def load(self, request: EvaluationRequest, budget: TimeBudget) -> CompiledPolicy:
        policy = self._policies.get(request.workspace_id, request.bundle_hash)
        if policy is None:
            policy = await self._wait(self._find_or_start_build(request), budget)
        if policy.policy_version_id != request.policy_version_id:
            raise PolicyEngineErrors.validation_failed()
        return policy

    async def _wait(
        self, build: asyncio.Task[CompiledPolicy], budget: TimeBudget
    ) -> CompiledPolicy:
        # wait() leaves the build running when the time is up or the caller is gone. If it were
        # stopped, every call after a publish would start it again, and all would be blocked.
        done, _ = await asyncio.wait({build}, timeout=budget.left_ms() / 1000)
        if not done:
            raise PolicyEngineErrors.time_budget_used_up()
        return build.result()

    def _find_or_start_build(self, request: EvaluationRequest) -> asyncio.Task[CompiledPolicy]:
        key = (request.workspace_id, request.bundle_hash)
        running = self._builds.get(key)
        if running:
            return running
        if not request.bundle:
            raise PolicyEngineErrors.policy_version_unknown()
        definition = self._open_bundle(request)
        if len(self._builds) >= MAX_BUILDS:
            raise PolicyEngineErrors.time_budget_used_up()
        build = asyncio.create_task(
            self._build(definition, request.bundle_hash, len(request.bundle))
        )
        self._builds[key] = build
        build.add_done_callback(lambda ended: self._forget_build(key, ended))
        return build

    def _open_bundle(self, request: EvaluationRequest) -> PolicyDefinition:
        if len(request.bundle) > MAX_BUNDLE_BYTES:
            raise PolicyEngineErrors.payload_too_large()
        if BundleHash.of(request.bundle) != request.bundle_hash:
            raise PolicyEngineErrors.validation_failed()
        definition = self._codec.decode(request.bundle)
        keys = {rule.key for rule in definition.rules}
        if (
            # Security: a real bundle of another workspace has a correct hash too.
            definition.workspace_id != request.workspace_id
            or definition.policy_version_id != request.policy_version_id
            or len(definition.rules) > MAX_RULES
            or len(keys) != len(definition.rules)
            or not all(rule.is_enabled for rule in definition.rules)
        ):
            raise PolicyEngineErrors.validation_failed()
        return definition

    async def _build(
        self, definition: PolicyDefinition, bundle_hash: BundleHash, bundle_bytes: int
    ) -> CompiledPolicy:
        rules = []
        for rule in definition.rules:
            rules.append(await self._turns.run(partial(_compile, rule)))
        policy = CompiledPolicy(
            workspace_id=definition.workspace_id,
            policy_version_id=definition.policy_version_id,
            policy_version_no=definition.policy_version_no,
            bundle_hash=bundle_hash,
            bundle_bytes=bundle_bytes,
            rules=tuple(rules),
        )
        self._policies.put(policy)
        return policy

    def _forget_build(self, key: PolicyKey, build: asyncio.Task[CompiledPolicy]) -> None:
        del self._builds[key]
        if not build.cancelled():
            # Security: asyncio logs an error that nobody has read, and it could hold a rule.
            build.exception()


def _compile(definition: RuleDefinition) -> Rule:
    try:
        return compile_rule(definition)
    except RuleRefused:
        # Raised below, so the error to the caller does not carry this one along.
        pass
    # Security: the whole bundle is refused. Leaving one rule out could be the one that blocks.
    raise PolicyEngineErrors.validation_failed()
