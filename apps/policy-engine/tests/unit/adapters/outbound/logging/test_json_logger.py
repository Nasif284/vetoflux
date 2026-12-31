import json
from datetime import UTC, datetime, timedelta
from io import StringIO
from typing import NoReturn

import pytest
import structlog

from policy_engine.adapters.outbound.logging.json_logger import LOG_FIELDS, create_logger

ALLOWED = [
    "request_id",
    "workspace_id",
    "verdict",
    "rule_key",
    "duration_ms",
    "error",
    "library",
    "direction",
    "content_bytes",
    "finding_counts",
]
FORBIDDEN = ["arguments", "expression", "password"]


class Secretive:
    def __repr__(self) -> str:
        return "PLANTED"

    __str__ = __repr__


def refuse_constant(name: str) -> NoReturn:
    raise ValueError(name)


def lines(stream: StringIO) -> list[dict[str, object]]:
    """Every line must be one strict JSON object that ends with a newline."""
    text = stream.getvalue()
    assert not text or text.endswith("\n")
    parsed = [json.loads(line, parse_constant=refuse_constant) for line in text.splitlines()]
    assert all(isinstance(line, dict) for line in parsed)
    return parsed


def only_line(stream: StringIO) -> dict[str, object]:
    [line] = lines(stream)
    return line


@pytest.mark.parametrize("name", FORBIDDEN)
def test_redacts_a_field_that_is_not_on_the_list(name: str) -> None:
    stream = StringIO()

    create_logger(level="info", stream=stream).info("call", **{name: "PLANTED"})

    assert only_line(stream)[name] == "[redacted]"
    assert "PLANTED" not in stream.getvalue()


@pytest.mark.parametrize(
    "value",
    [{"password": "PLANTED"}, ["PLANTED"], Secretive(), ValueError("PLANTED")],
    ids=["dict", "list", "object", "error"],
)
def test_redacts_a_forbidden_field_of_any_type(value: object) -> None:
    stream = StringIO()

    create_logger(level="info", stream=stream).info("call", arguments=value)

    assert only_line(stream)["arguments"] == "[redacted]"
    assert "PLANTED" not in stream.getvalue()


def test_redacts_bound_fields_that_are_not_on_the_list() -> None:
    stream = StringIO()
    logger = create_logger(level="info", stream=stream)

    fields = {"password": "PLANTED", "request_id": "r-1"}
    logger.bind(**fields).info("call")

    line = only_line(stream)
    assert (line["password"], line["request_id"]) == ("[redacted]", "r-1")
    assert "PLANTED" not in stream.getvalue()


def test_redacts_the_exception_of_logger_exception() -> None:
    stream = StringIO()
    logger = create_logger(level="info", stream=stream)

    try:
        raise ValueError("PLANTED")
    except ValueError:
        logger.exception("call_failed")

    line = only_line(stream)
    assert (line["msg"], line["level"], line["exc_info"]) == ("call_failed", "error", "[redacted]")
    assert "PLANTED" not in stream.getvalue()
    assert "Traceback" not in stream.getvalue()


@pytest.mark.parametrize(
    ("value", "written"),
    [
        (Secretive(), "Secretive"),
        (ValueError("PLANTED"), "ValueError"),
        (b"PLANTED", "bytes"),
        ({"PLANTED"}, "set"),
        ([1, Secretive()], [1, "Secretive"]),
        (float("nan"), "float"),
    ],
    ids=["object", "error", "bytes", "set", "nested", "nan"],
)
def test_writes_the_class_name_of_a_value_json_cannot_hold(value: object, written: object) -> None:
    stream = StringIO()

    create_logger(level="info", stream=stream).info("call", error=value)

    assert only_line(stream)["error"] == written
    assert "PLANTED" not in stream.getvalue()


def test_writes_a_list_that_holds_itself_without_failing() -> None:
    stream = StringIO()
    loop: list[object] = []
    loop.append(loop)

    create_logger(level="info", stream=stream).info("call", error=loop)

    assert only_line(stream)["msg"] == "call"


@pytest.mark.parametrize("break_", ["\n", "\r\n", "\r", "\u2028"], ids=["lf", "crlf", "cr", "ls"])
def test_a_newline_in_a_value_cannot_start_a_new_line(break_: str) -> None:
    stream = StringIO()
    forged = f'first{break_}{{"level":"info"}}'

    create_logger(level="info", stream=stream).info(forged, error=forged)

    line = only_line(stream)
    assert (line["msg"], line["error"]) == ("[redacted]", forged)


@pytest.mark.parametrize(
    ("message", "arguments"),
    [("denied %s", ["PLANTED"]), ("PLANTED", []), ("rule PLANTED failed", []), ("", [])],
    ids=["argument", "capitals", "sentence", "empty"],
)
def test_redacts_a_message_that_is_not_an_event_name(message: str, arguments: list[str]) -> None:
    stream = StringIO()

    create_logger(level="info", stream=stream).info(message, *arguments)

    assert only_line(stream)["msg"] == "[redacted]"
    assert "PLANTED" not in stream.getvalue()


@pytest.mark.parametrize("level", ["", "verbose"], ids=["empty", "word"])
def test_refuses_an_unknown_level(level: str) -> None:
    with pytest.raises(ValueError):
        create_logger(level=level, stream=StringIO())


def test_the_list_of_fields_is_fixed_and_holds_no_content() -> None:
    assert isinstance(LOG_FIELDS, frozenset)
    assert LOG_FIELDS >= set(ALLOWED)
    assert not LOG_FIELDS & set(FORBIDDEN)


def test_writes_one_object_with_time_level_service_message_and_fields() -> None:
    stream = StringIO()
    fields: dict[str, object] = {
        "request_id": "r-1",
        "workspace_id": "w-1",
        "verdict": "block",
        "rule_key": "block-refunds",
        "duration_ms": 1.5,
        "error": None,
        "library": "grpc",
    }
    before = datetime.now(UTC) - timedelta(seconds=1)

    create_logger(level="info", stream=stream).info("evaluated", **fields)

    line = only_line(stream)
    written_at = datetime.fromisoformat(str(line.pop("time")))
    assert written_at.utcoffset() == timedelta(0)
    assert before <= written_at <= datetime.now(UTC) + timedelta(seconds=1)
    assert line == {"level": "info", "service": "policy-engine", "msg": "evaluated", **fields}


@pytest.mark.parametrize(
    ("method", "written"),
    [
        ("critical", "critical"),
        ("fatal", "critical"),
        ("error", "error"),
        ("warning", "warning"),
        ("warn", "warning"),
        ("info", "info"),
        ("debug", "debug"),
    ],
)
def test_names_the_level_of_each_line(method: str, written: str) -> None:
    stream = StringIO()
    logger = create_logger(level="debug", stream=stream)

    getattr(logger, method)("call")

    assert only_line(stream)["level"] == written


@pytest.mark.parametrize(
    ("level", "written"),
    [
        ("fatal", ["critical"]),
        ("error", ["critical", "error"]),
        ("warn", ["critical", "error", "warning"]),
        ("info", ["critical", "error", "warning", "info"]),
        ("debug", ["critical", "error", "warning", "info", "debug"]),
        ("trace", ["critical", "error", "warning", "info", "debug"]),
    ],
)
def test_writes_nothing_below_its_level(level: str, written: list[str]) -> None:
    stream = StringIO()
    logger = create_logger(level=level, stream=stream)

    for write in (logger.critical, logger.error, logger.warning, logger.info, logger.debug):
        write("call")

    assert [line["level"] for line in lines(stream)] == written


def test_each_logger_has_its_own_stream_and_level_and_sets_nothing_globally() -> None:
    before = (structlog.is_configured(), structlog.get_config())
    quiet, loud = StringIO(), StringIO()
    first = create_logger(level="error", stream=quiet)
    second = create_logger(level="debug", stream=loud)

    first.info("first")
    second.info("second")

    assert lines(quiet) == []
    assert only_line(loud)["msg"] == "second"
    assert (structlog.is_configured(), structlog.get_config()) == before


def test_writes_counts_per_kind_and_nothing_nested_deeper() -> None:
    stream = StringIO()
    counts = {"EMAIL": 2, "CARD": {"value": "PLANTED"}}

    create_logger(level="info", stream=stream).info("call_done", detection_counts=counts)

    assert only_line(stream)["detection_counts"] == {"EMAIL": 2, "CARD": "dict"}
