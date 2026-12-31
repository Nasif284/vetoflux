import asyncio
import gc
import json
import logging
import warnings
from collections.abc import Iterator
from io import StringIO
from uuid import uuid4

import celpy
import pytest
import sqlglot

from policy_engine.adapters.outbound.logging.json_logger import create_logger
from policy_engine.adapters.outbound.logging.library_logs import route_library_logs
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.sql_guard import read_sql

SILENCED = ["sqlglot", "celpy", "celpy.Evaluator", "celpy.NameContainer", "celpy.celpy.evaluation"]


def loggers() -> list[logging.Logger]:
    known = logging.root.manager.loggerDict.values()
    return [logger for logger in known if isinstance(logger, logging.Logger)]


def from_pytest(handler: logging.Handler) -> bool:
    return type(handler).__module__.startswith("_pytest")


@pytest.fixture(autouse=True)
def restore_logging() -> Iterator[None]:
    """Puts the process's logging back, so no later test runs with these changes."""
    # Creates the loggers under test first, so their state is saved too.
    for name in [*SILENCED, "asyncio", "py.warnings"]:
        logging.getLogger(name)
    root = logging.getLogger()
    root_handlers = [handler for handler in root.handlers if not from_pytest(handler)]
    root_level = root.level
    saved = [
        (lg, lg.level, list(lg.handlers), lg.propagate, lg.disabled, list(lg.filters))
        for lg in loggers()
    ]
    show_warning = warnings.showwarning

    yield

    logging.captureWarnings(False)
    warnings.showwarning = show_warning
    root.handlers = root_handlers + [handler for handler in root.handlers if from_pytest(handler)]
    root.setLevel(root_level)
    for logger, level, handlers, propagate, disabled, filters in saved:
        logger.setLevel(level)
        logger.handlers = handlers
        logger.propagate = propagate
        logger.disabled = disabled
        logger.filters = filters


def routed() -> StringIO:
    stream = StringIO()
    route_library_logs(create_logger(level="debug", stream=stream))
    return stream


def lines(stream: StringIO) -> list[dict[str, object]]:
    return [json.loads(line) for line in stream.getvalue().splitlines()]


def without_time(line: dict[str, object]) -> dict[str, object]:
    return {name: value for name, value in line.items() if name != "time"}


def library_line(library: str, level: str, **more: str) -> dict[str, object]:
    return {
        "level": level,
        "service": "policy-engine",
        "msg": "library_log",
        "library": library,
        **more,
    }


def new_name(parent: str) -> str:
    return f"{parent}.made_later_{uuid4().hex}"


def assert_nothing_printed(capsys: pytest.CaptureFixture[str]) -> None:
    printed = capsys.readouterr()
    assert (printed.out, printed.err) == ("", "")


@pytest.mark.parametrize("name", SILENCED)
def test_the_sql_and_cel_libraries_write_nothing(
    name: str, capsys: pytest.CaptureFixture[str]
) -> None:
    stream = routed()
    logger = logging.getLogger(name)

    logger.critical("PLANTED %s", "PLANTED")
    logger.error("PLANTED")
    logger.warning("PLANTED")

    assert stream.getvalue() == ""
    assert_nothing_printed(capsys)


@pytest.mark.parametrize("parent", ["sqlglot", "celpy"])
def test_a_logger_they_make_later_writes_nothing_even_with_its_own_level(
    parent: str, capsys: pytest.CaptureFixture[str]
) -> None:
    stream = routed()
    later = logging.getLogger(new_name(parent))
    later.critical("PLANTED")
    later.setLevel(logging.DEBUG)
    later.critical("PLANTED")
    later.debug("PLANTED")

    assert stream.getvalue() == ""
    assert_nothing_printed(capsys)


@pytest.mark.parametrize(
    ("severity", "level"),
    [(logging.WARNING, "warning"), (logging.ERROR, "error"), (logging.CRITICAL, "error")],
    ids=["warning", "error", "critical"],
)
def test_keeps_only_the_name_and_level_of_another_librarys_record(
    severity: int, level: str, capsys: pytest.CaptureFixture[str]
) -> None:
    stream = routed()
    name = new_name("some_library")

    logging.getLogger(name).log(
        severity, "PLANTED %s", "PLANTED-argument", extra={"detail": "PLANTED"}, stack_info=True
    )

    assert [without_time(line) for line in lines(stream)] == [library_line(name, level)]
    assert "PLANTED" not in stream.getvalue()
    assert "Stack" not in stream.getvalue()
    assert_nothing_printed(capsys)


@pytest.mark.parametrize(
    ("method", "level"), [("exception", "error"), ("warning", "warning")], ids=["error", "warning"]
)
def test_adds_only_the_class_name_of_an_exception(
    method: str, level: str, capsys: pytest.CaptureFixture[str]
) -> None:
    stream = routed()
    name = new_name("some_library")

    try:
        raise KeyError("PLANTED")
    except KeyError:
        getattr(logging.getLogger(name), method)("PLANTED", exc_info=True)

    expected = library_line(name, level, error="KeyError")
    assert [without_time(line) for line in lines(stream)] == [expected]
    assert "PLANTED" not in stream.getvalue()
    assert "Traceback" not in stream.getvalue()
    assert_nothing_printed(capsys)


def test_a_record_that_cannot_be_formatted_shows_nothing(
    capsys: pytest.CaptureFixture[str],
) -> None:
    stream = routed()
    name = new_name("some_library")

    logging.getLogger(name).warning("%d %s", "PLANTED")

    assert [without_time(line) for line in lines(stream)] == [library_line(name, "warning")]
    assert "PLANTED" not in stream.getvalue()
    assert_nothing_printed(capsys)


@pytest.mark.parametrize("own_level", [logging.NOTSET, logging.DEBUG], ids=["unset", "debug"])
def test_writes_nothing_below_warning(own_level: int, capsys: pytest.CaptureFixture[str]) -> None:
    stream = routed()
    logger = logging.getLogger(new_name("some_library"))
    logger.setLevel(own_level)

    logger.info("PLANTED")
    logger.debug("PLANTED")

    assert stream.getvalue() == ""
    assert_nothing_printed(capsys)


def test_removes_the_handlers_that_were_on_the_root_logger(
    capsys: pytest.CaptureFixture[str],
) -> None:
    old_stream = StringIO()
    old_handler = logging.StreamHandler(old_stream)
    logging.getLogger().addHandler(old_handler)
    logging.getLogger().setLevel(logging.DEBUG)

    routed()
    logging.getLogger(new_name("some_library")).error("PLANTED")
    logging.error("PLANTED")

    assert old_handler not in logging.getLogger().handlers
    assert old_stream.getvalue() == ""
    assert_nothing_printed(capsys)


def test_a_warning_shows_neither_its_text_nor_its_source(
    capsys: pytest.CaptureFixture[str],
) -> None:
    stream = routed()
    warnings.simplefilter("always")

    warnings.warn("PLANTED", UserWarning, stacklevel=1)

    assert [without_time(line) for line in lines(stream)] == [
        library_line("py.warnings", "warning")
    ]
    assert_nothing_printed(capsys)


@pytest.mark.parametrize(
    "sql", ["CALL PLANTED()", "ALTER TABLE PLANTED FROB x"], ids=["call", "alter"]
)
def test_sqlglot_cannot_show_the_sql_it_warns_about(
    sql: str, capsys: pytest.CaptureFixture[str]
) -> None:
    stream = routed()

    sqlglot.parse(sql, read="postgres")
    with pytest.raises(EvaluationFailed):
        read_sql(sql)

    assert stream.getvalue() == ""
    assert_nothing_printed(capsys)


def test_celpy_cannot_show_the_rule_it_reads(capsys: pytest.CaptureFixture[str]) -> None:
    stream = routed()
    environment = celpy.Environment()

    program = environment.program(environment.compile('"PLANTED" == "x"'))
    program.evaluate({})

    assert stream.getvalue() == ""
    assert_nothing_printed(capsys)


def test_an_exception_no_task_reader_took_shows_only_its_class(
    capsys: pytest.CaptureFixture[str],
) -> None:
    stream = routed()

    async def fail() -> None:
        raise ValueError("PLANTED")

    async def leave_it() -> None:
        task = asyncio.create_task(fail())
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        del task
        gc.collect()

    asyncio.run(leave_it())

    expected = library_line("asyncio", "error", error="ValueError")
    assert [without_time(line) for line in lines(stream)] == [expected]
    assert "PLANTED" not in stream.getvalue()
    assert_nothing_printed(capsys)
