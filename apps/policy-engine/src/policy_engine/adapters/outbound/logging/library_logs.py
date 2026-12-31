import logging

from structlog.typing import FilteringBoundLogger

# Security: they log the SQL text and the values of a rule, and an agent decides how often.
SILENT_LIBRARIES = ("sqlglot", "celpy")


def route_library_logs(logger: FilteringBoundLogger) -> None:
    """Keeps every library from writing its own text, which can hold what a caller sent."""
    for name in SILENT_LIBRARIES:
        library = logging.getLogger(name)
        library.handlers = [logging.NullHandler()]
        library.propagate = False
    root = logging.getLogger()
    root.handlers = [_WithoutText(logger)]
    root.setLevel(logging.WARNING)
    logging.captureWarnings(True)


class _WithoutText(logging.Handler):
    """Says that a library logged something, and never what."""

    def __init__(self, logger: FilteringBoundLogger) -> None:
        super().__init__(logging.WARNING)
        self._logger = logger

    def emit(self, record: logging.LogRecord) -> None:
        fields = {"library": record.name}
        if record.exc_info and record.exc_info[0]:
            fields["error"] = record.exc_info[0].__name__
        if record.levelno >= logging.ERROR:
            self._logger.error("library_log", **fields)
        else:
            self._logger.warning("library_log", **fields)
