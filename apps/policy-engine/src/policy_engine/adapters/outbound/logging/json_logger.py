import logging
import math
import re
from typing import TextIO

import structlog
from structlog.typing import EventDict, FilteringBoundLogger, WrappedLogger

SERVICE = "policy-engine"
CENSOR = "[redacted]"
EVENT_NAME = re.compile(r"[a-z_]{1,40}")
# The names of packages/logger, so every service has the same LOG_LEVEL values.
LEVELS = {
    "fatal": logging.CRITICAL,
    "error": logging.ERROR,
    "warn": logging.WARNING,
    "info": logging.INFO,
    "debug": logging.DEBUG,
    "trace": logging.DEBUG,
}
# Security: only these are written. No arguments, content, expressions, excerpts, JSON pointers,
# tool definitions or exception messages, so do not add a field that can hold one of them.
LOG_FIELDS = frozenset(
    {
        "request_id",
        "workspace_id",
        "method",
        "mode",
        "policy_version_id",
        "verdict",
        "reason",
        "rule_key",
        "direction",
        "detection_counts",
        "finding_counts",
        "arguments_bytes",
        "bundle_bytes",
        "content_bytes",
        "rule_count",
        "problem_count",
        "duration_ms",
        "status",
        "code",
        "error",
        "library",
        "worker",
        "port",
        "signal",
    }
)


def create_logger(*, level: str, stream: TextIO) -> FilteringBoundLogger:
    """Writes one JSON object per line. The message is an event name, such as `call_done`."""
    if level not in LEVELS:
        raise ValueError("unknown log level")
    logger: FilteringBoundLogger = structlog.wrap_logger(
        structlog.PrintLogger(stream),
        wrapper_class=structlog.make_filtering_bound_logger(LEVELS[level]),
        processors=[
            _redact,
            _add_service,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True, key="time"),
            structlog.processors.EventRenamer("msg"),
            structlog.processors.JSONRenderer(allow_nan=False),
        ],
    )
    return logger


def _redact(_logger: WrappedLogger, _method: str, event: EventDict) -> EventDict:
    # Security: a value that was put into the message would get past the list of fields.
    message = str(event.pop("event", ""))
    line = {name: _plain(value) if name in LOG_FIELDS else CENSOR for name, value in event.items()}
    line["event"] = message if EVENT_NAME.fullmatch(message) else CENSOR
    return line


def _add_service(_logger: WrappedLogger, _method: str, event: EventDict) -> EventDict:
    event["service"] = SERVICE
    return event


def _plain(value: object) -> object:
    match value:
        case list():
            return [_scalar(item) for item in value]
        case dict():
            return {str(name): _scalar(item) for name, item in value.items()}
        case _:
            return _scalar(value)


def _scalar(value: object) -> object:
    if value is None or isinstance(value, (str, int)):
        return value
    if isinstance(value, float) and math.isfinite(value):
        return value
    # Security: never repr(), which can show what an object holds.
    return type(value).__name__
