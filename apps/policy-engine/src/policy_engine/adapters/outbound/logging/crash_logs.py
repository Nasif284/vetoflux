import sys
import threading
from types import TracebackType

from structlog.typing import FilteringBoundLogger


def route_crashes(logger: FilteringBoundLogger) -> None:
    """Replaces Python's own crash report, whose text can hold what a caller sent."""

    def report(kind: type[BaseException] | None) -> None:
        logger.error("crashed", error=kind.__name__ if kind else "unknown")

    def on_crash(
        kind: type[BaseException], _error: BaseException, _trace: TracebackType | None
    ) -> None:
        report(kind)

    sys.excepthook = on_crash
    threading.excepthook = lambda crash: report(crash.exc_type)
    sys.unraisablehook = lambda crash: report(crash.exc_type)
