"""What S2 relies on in sqlglot, and what it must not leave to sqlglot."""

import logging
import time

import pytest
import sqlglot
from sqlglot import exp
from sqlglot.errors import ParseError, SqlglotError

DIALECTS = ("postgres", "mysql")


@pytest.mark.parametrize("dialect", DIALECTS)
def test_several_statements_come_back_as_several_trees(dialect: str) -> None:
    trees = sqlglot.parse("SELECT 1; DROP TABLE t", read=dialect)

    assert [type(tree) for tree in trees] == [exp.Select, exp.Drop]


@pytest.mark.parametrize("dialect", DIALECTS)
def test_a_write_inside_a_with_is_found_by_walking_the_tree(dialect: str) -> None:
    [tree] = sqlglot.parse("WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d", read=dialect)

    assert isinstance(tree, exp.Select)
    assert tree.find(exp.Delete) is not None


@pytest.mark.parametrize("dialect", DIALECTS)
@pytest.mark.parametrize("sql", ["CALL drop_all()", "EXECUTE plan", "ALTER TABLE t FROB x"])
def test_unknown_statements_become_a_command_and_their_text_is_logged(
    sql: str, dialect: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.WARNING)

    [tree] = sqlglot.parse(sql, read=dialect)

    assert isinstance(tree, exp.Command)
    # Security: this is why S2 has to switch the "sqlglot" logger off.
    assert sql in caplog.text
    assert {record.name for record in caplog.records} == {"sqlglot"}


# Security: S2 needs a list of allowed kinds; refusing only Command would let these through.
@pytest.mark.parametrize("dialect", DIALECTS)
@pytest.mark.parametrize(
    ("sql", "kind"),
    [
        ("GRANT ALL ON t TO u", exp.Grant),
        ("COPY t FROM '/etc/x'", exp.Copy),
        ("SET x = 1", exp.Set),
        ("BEGIN", exp.Transaction),
        ("USE db", exp.Use),
    ],
)
def test_some_dangerous_statements_are_not_a_command(
    sql: str, kind: type[object], dialect: str
) -> None:
    [tree] = sqlglot.parse(sql, read=dialect)

    assert isinstance(tree, kind)


# Security: MySQL runs the text in these comments, so S2 must refuse them before parsing.
@pytest.mark.parametrize("dialect", DIALECTS)
@pytest.mark.parametrize(
    "sql", ["SELECT 1 /*!50000 ; DROP TABLE t */", "SELECT 1 /*M! ; DROP TABLE t */"]
)
def test_executable_comments_are_treated_as_ordinary_comments(sql: str, dialect: str) -> None:
    [tree] = sqlglot.parse(sql, read=dialect)

    assert isinstance(tree, exp.Select)
    assert tree.find(exp.Drop) is None


@pytest.mark.parametrize("dialect", DIALECTS)
def test_a_nul_character_is_skipped_like_a_space(dialect: str) -> None:
    [tree] = sqlglot.parse("DELETE FROM t\0 WHERE id = 1", read=dialect)

    assert isinstance(tree, exp.Delete)


@pytest.mark.parametrize("dialect", DIALECTS)
@pytest.mark.parametrize("sql", ["", "-- nothing", "/*!50000 DROP TABLE t */"])
def test_text_without_a_statement_gives_none(sql: str, dialect: str) -> None:
    assert sqlglot.parse(sql, read=dialect) == [None]


@pytest.mark.parametrize(
    ("sql", "reads_it", "refuses_it"),
    [
        ("DELETE FROM t # WHERE id = 1", "mysql", "postgres"),
        ("DELETE FROM t --x WHERE id = 1", "postgres", "mysql"),
    ],
)
def test_the_dialects_disagree_about_what_a_comment_is(
    sql: str, reads_it: str, refuses_it: str
) -> None:
    [tree] = sqlglot.parse(sql, read=reads_it)

    assert isinstance(tree, exp.Delete)
    assert tree.args.get("where") is None
    with pytest.raises(ParseError):
        sqlglot.parse(sql, read=refuses_it)


@pytest.mark.parametrize("dialect", DIALECTS)
def test_an_error_message_quotes_the_sql(dialect: str) -> None:
    with pytest.raises(SqlglotError) as caught:
        sqlglot.parse("SELECT private_text private_text private_text", read=dialect)

    # Security: this is why S2 never logs or returns the message.
    assert "private_text" in str(caught.value)


@pytest.mark.parametrize("dialect", DIALECTS)
@pytest.mark.parametrize(
    "sql",
    [
        "SELECT " + "(" * 5000 + "1" + ")" * 5000,
        "SELECT " + "NOT " * 2000 + "a",
        "SELECT " + "CASE WHEN a THEN " * 300 + "1" + " END" * 300,
    ],
    ids=["parentheses", "not", "case"],
)
def test_deep_nesting_is_a_parse_error_within_a_second(sql: str, dialect: str) -> None:
    started = time.monotonic()

    with pytest.raises(ParseError):
        sqlglot.parse(sql, read=dialect)

    assert time.monotonic() - started < 1
