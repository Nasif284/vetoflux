import gc
import json
import sys
import threading
from collections.abc import Iterator
from io import StringIO

import pytest

from policy_engine.adapters.outbound.logging.crash_logs import route_crashes
from policy_engine.adapters.outbound.logging.json_logger import create_logger

PLANTED = "planted-argument"


@pytest.fixture
def log() -> Iterator[StringIO]:
    hooks = (sys.excepthook, threading.excepthook, sys.unraisablehook)
    stream = StringIO()
    try:
        route_crashes(create_logger(level="info", stream=stream))
        yield stream
    finally:
        sys.excepthook, threading.excepthook, sys.unraisablehook = hooks


def assert_one_crash_line(log: StringIO, error: str, capfd: pytest.CaptureFixture[str]) -> None:
    lines = [json.loads(line) for line in log.getvalue().splitlines()]
    assert len(lines) == 1, lines
    assert (lines[0]["level"], lines[0]["msg"], lines[0]["error"]) == ("error", "crashed", error)
    assert PLANTED not in log.getvalue()
    assert "[redacted]" not in lines[0].values()
    assert capfd.readouterr() == ("", "")


def raised() -> ValueError:
    try:
        raise ValueError(PLANTED)
    except ValueError as error:
        return error


def test_an_uncaught_exception_is_one_line_without_its_text(
    log: StringIO, capfd: pytest.CaptureFixture[str]
) -> None:
    error = raised()

    sys.excepthook(ValueError, error, error.__traceback__)

    assert_one_crash_line(log, "ValueError", capfd)


def test_an_exception_in_a_thread_is_one_line_without_its_text(
    log: StringIO, capfd: pytest.CaptureFixture[str]
) -> None:
    def fail() -> None:
        raise KeyError(PLANTED)

    thread = threading.Thread(target=fail, name=PLANTED)
    thread.start()
    thread.join(5)

    assert_one_crash_line(log, "KeyError", capfd)


class FailsWhenDeleted:
    def __del__(self) -> None:
        raise RuntimeError(PLANTED)

    def __repr__(self) -> str:
        return PLANTED


def test_an_exception_that_cannot_be_raised_is_one_line_without_its_text(
    log: StringIO, capfd: pytest.CaptureFixture[str]
) -> None:
    doomed = FailsWhenDeleted()

    del doomed
    gc.collect()

    assert_one_crash_line(log, "RuntimeError", capfd)
