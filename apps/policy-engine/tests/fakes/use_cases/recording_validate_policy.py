import asyncio

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.validate_policy import ValidationResult
from policy_engine.domain.entities.policy_definition import PolicyDefinition
from policy_engine.domain.value_objects.bundle_hash import BundleHash

PACKED = ValidationResult((), (), b"packed", BundleHash.of(b"packed"))


class RecordingValidatePolicy:
    """Answers with one result or one error. With `hold`, a call waits until it is set."""

    def __init__(
        self,
        result: ValidationResult = PACKED,
        *,
        error: BaseException | None = None,
        hold: asyncio.Event | None = None,
    ) -> None:
        self._result = result
        self._error = error
        self._hold = hold
        self.policies: list[PolicyDefinition] = []
        self.stopwatches: list[Stopwatch] = []

    async def execute(self, policy: PolicyDefinition, stopwatch: Stopwatch) -> ValidationResult:
        self.policies.append(policy)
        self.stopwatches.append(stopwatch)
        if self._hold:
            await self._hold.wait()
        if self._error:
            raise self._error
        return self._result
