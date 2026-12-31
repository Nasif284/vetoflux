from dataclasses import dataclass, field
from typing import Protocol

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.domain.entities.policy_definition import PolicyDefinition
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from policy_engine.domain.value_objects.rule_problem import RuleProblem


@dataclass(frozen=True)
class ValidationResult:
    errors: tuple[RuleProblem, ...]
    warnings: tuple[RuleProblem, ...]
    # Empty, and without a hash, when there is an error. Holds the rules' text, so not in repr.
    bundle: bytes = field(default=b"", repr=False)
    bundle_hash: BundleHash | None = None

    @property
    def is_valid(self) -> bool:
        return not self.errors


class ValidatePolicy(Protocol):
    async def execute(self, policy: PolicyDefinition, stopwatch: Stopwatch) -> ValidationResult: ...
