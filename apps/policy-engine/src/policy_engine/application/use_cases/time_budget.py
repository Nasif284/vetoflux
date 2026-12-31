from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors


class TimeBudget:
    def __init__(
        self, stopwatch: Stopwatch, limit_ms: float, caller_waits_ms: float | None = None
    ) -> None:
        self._stopwatch = stopwatch
        self._limit_ms = limit_ms if caller_waits_ms is None else min(limit_ms, caller_waits_ms)

    def left_ms(self) -> float:
        """Raises when nothing is left. An error, so the same call never has two verdicts."""
        left = self._limit_ms - self._stopwatch.elapsed_ms()
        if left <= 0:
            raise PolicyEngineErrors.time_budget_used_up()
        return left
