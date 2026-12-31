from structlog.typing import FilteringBoundLogger

from policy_engine.application.ports.services.stopwatch import Stopwatch


class RequestLog:
    """Collects what may be known about one call and writes it as one line."""

    def __init__(self, logger: FilteringBoundLogger, method: str, stopwatch: Stopwatch) -> None:
        self._logger = logger
        self._stopwatch = stopwatch
        self._fields: dict[str, object] = {"method": method}

    def add(self, **fields: object) -> None:
        """Security: only checked ids and counts, never text of the call or the policy."""
        self._fields.update(fields)

    def write(self, status: str) -> None:
        duration_ms = round(self._stopwatch.elapsed_ms(), 3)
        self._logger.info("call_done", **self._fields, status=status, duration_ms=duration_ms)
