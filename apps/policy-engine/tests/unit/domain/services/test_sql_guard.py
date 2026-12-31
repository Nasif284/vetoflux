import dataclasses
import time
import traceback

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from policy_engine.domain.enums.sql_statement import SqlStatement
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.sql_guard import SqlFacts, SqlGuard, read_sql
from policy_engine.domain.value_objects.masked_text import MaskedText

DANGER = list(SqlStatement)


def assert_fails(sql: str) -> None:
    with pytest.raises(EvaluationFailed):
        read_sql(sql)


def as_text(value: str) -> MaskedText:
    return MaskedText(value, value)


def select_columns(count: int) -> str:
    return "".join(["SELECT ", ",".join(["a"] * count)])


def select_nested(depth: int) -> str:
    return "".join(["SELECT ", "(" * depth, "1", ")" * depth])


def select_of_length(length: int) -> str:
    return "".join(["SELECT '", "a" * (length - len("SELECT ''")), "'"])


@pytest.mark.parametrize(
    "sql",
    [
        "",
        "   \t\n\r\n ",
        "-- only a comment",
        "/* only a comment */",
        ";",
        "SELECT FROM WHERE",
        "this is not sql at all",
        "SELECT a FROM t WHERE (",
        "SELECT 'unclosed",
    ],
    ids=[
        "empty",
        "spaces",
        "line-comment",
        "block-comment",
        "semicolon",
        "keywords-only",
        "prose",
        "unclosed-bracket",
        "unclosed-string",
    ],
)
def test_fails_for_empty_text_and_text_it_cannot_parse(sql: str) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT 1; SELECT 2",
        "SELECT 1; DROP TABLE t",
        "SELECT 1; /* c */ DROP TABLE t",
        "SELECT 1; -- c\nDROP TABLE t",
        "SELECT ';'; DROP TABLE t",
        "DELETE FROM t WHERE id = 1; DELETE FROM t",
    ],
    ids=["two-selects", "drop", "after-block", "after-line", "string-semicolon", "two-deletes"],
)
def test_fails_for_two_statements_also_after_a_comment_or_a_semicolon_in_a_string(
    sql: str,
) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT a FROM t;",
        "SELECT a FROM t; -- done",
        "SELECT a FROM t; /* done */",
        "SELECT ';' FROM t",
        "SELECT a FROM t WHERE b = 'x;y'",
    ],
    ids=["semicolon", "then-line-comment", "then-block-comment", "in-string", "in-where"],
)
def test_reads_a_trailing_semicolon_and_a_semicolon_in_a_string(sql: str) -> None:
    facts = read_sql(sql)

    assert facts.statement == SqlStatement.SELECT
    assert facts.tables == ("t",)


@pytest.mark.parametrize(
    "sql",
    [
        "DO $$ BEGIN DELETE FROM t; END $$",
        "EXECUTE plan",
        "CALL drop_all()",
        "COPY t FROM '/etc/x'",
        "GRANT ALL ON t TO u",
        "REVOKE ALL ON t FROM u",
        "SET x = 1",
        "BEGIN",
        "COMMIT",
        "ROLLBACK",
        "USE db",
        "EXPLAIN SELECT a FROM t",
        "EXPLAIN ANALYZE DELETE FROM t",
        "DESCRIBE t",
        "SHOW TABLES",
        "VACUUM t",
        "LOCK TABLE t",
        "COMMENT ON TABLE t IS 'x'",
        "KILL 1",
        "PREPARE p AS DELETE FROM t",
        "CREATE USER u",
        "1+1",
        "SELECT a INTO copy FROM t",
    ],
    ids=[
        "do",
        "execute",
        "call",
        "copy",
        "grant",
        "revoke",
        "set",
        "begin",
        "commit",
        "rollback",
        "use",
        "explain",
        "explain-analyze",
        "describe",
        "show",
        "vacuum",
        "lock",
        "comment",
        "kill",
        "prepare",
        "create-user",
        "bare-expression",
        "select-into",
    ],
)
def test_fails_for_every_statement_that_is_not_allowed(sql: str) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT 1 /*!50000 ; DROP TABLE t */",
        "SELECT 1 /*M! ; DROP TABLE t */",
        "/*!50000 DROP TABLE t */",
        "SELECT a FROM t /*! */",
        "SELECT '/*!' FROM t",
        "SELECT a FROM t -- /*M!",
    ],
    ids=["mysql", "mariadb", "alone", "empty", "in-string", "in-line-comment"],
)
def test_fails_for_executable_comments_anywhere(sql: str) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    "character",
    ["\0", "\x01", "\x0b", "\x0c", "\r", "\x1b", "\x7f", "\u00a0", "\u2003", "\u2028", "\u0085"],
    ids=[
        "nul",
        "soh",
        "vertical-tab",
        "form-feed",
        "lone-cr",
        "escape",
        "del",
        "no-break-space",
        "em-space",
        "line-separator",
        "next-line",
    ],
)
@pytest.mark.parametrize(
    "shape",
    [("DELETE FROM t", " WHERE id = 1"), ("SELECT a FROM t -- x", "y")],
    ids=["between-words", "in-comment"],
)
def test_fails_for_control_characters_and_non_ascii_white_space(
    shape: tuple[str, str], character: str
) -> None:
    assert_fails(character.join(shape))


def test_reads_tabs_line_feeds_crlf_and_non_ascii_letters() -> None:
    facts = read_sql("SELECT a\tFROM t\nWHERE\r\nn = 'caf\u00e9'")

    assert facts == SqlFacts(SqlStatement.SELECT, True, ("t",))


@pytest.mark.parametrize(
    "sql",
    [
        select_of_length(10_001),
        select_columns(251),
        select_nested(51),
        select_nested(5_000),
    ],
    ids=["10001-characters", "502-tokens", "51-brackets", "5000-brackets"],
)
def test_stops_at_the_token_length_and_bracket_limits(sql: str) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    "sql",
    [select_of_length(10_000), select_columns(249), select_columns(250), select_nested(30)],
    ids=["10000-characters", "498-tokens", "500-tokens", "30-brackets"],
)
def test_reads_text_just_under_the_limits(sql: str) -> None:
    assert read_sql(sql).statement == SqlStatement.SELECT


def test_side_by_side_brackets_do_not_count_as_nested() -> None:
    sql = "".join(["SELECT ", ",".join(["(1)"] * 60)])

    assert read_sql(sql).statement == SqlStatement.SELECT


@pytest.mark.parametrize(
    "sql",
    [
        "WITH a AS (UPDATE x SET a = 1 WHERE id = 1 RETURNING *) DELETE FROM y WHERE id = 1",
        "WITH d AS (DELETE FROM t RETURNING *) INSERT INTO u SELECT * FROM d",
        "CREATE TABLE c AS WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d",
        "WITH i AS (INSERT INTO t (a) VALUES (1) RETURNING *) UPDATE u SET a = 1",
        "MERGE INTO t USING s ON t.id = s.id WHEN MATCHED THEN DELETE",
        "MERGE INTO t USING s ON t.id = s.id WHEN NOT MATCHED THEN INSERT (a) VALUES (1) "
        "WHEN MATCHED AND s.a = 1 THEN DELETE",
    ],
    ids=[
        "update-delete",
        "delete-insert",
        "create-delete",
        "insert-update",
        "merge-delete",
        "merge-insert-delete",
    ],
)
def test_fails_for_two_kinds_of_write_in_one_statement(sql: str) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    ("sql", "statement", "table"),
    [
        ("DROP TABLE t", SqlStatement.DROP, "t"),
        ("TRUNCATE TABLE t", SqlStatement.TRUNCATE, "t"),
        ("ALTER TABLE t ADD COLUMN c int", SqlStatement.ALTER, "t"),
        ("ALTER TABLE t DROP COLUMN c", SqlStatement.ALTER, "t"),
        ("DELETE FROM t", SqlStatement.DELETE, "t"),
        ("UPDATE t SET a = 1", SqlStatement.UPDATE, "t"),
        (
            "MERGE INTO t USING s ON t.id = s.id WHEN MATCHED THEN UPDATE SET a = 1 "
            "WHEN NOT MATCHED THEN INSERT (a) VALUES (1)",
            SqlStatement.MERGE,
            "t",
        ),
        ("INSERT INTO t (a) VALUES (1)", SqlStatement.INSERT, "t"),
        ("INSERT INTO t SELECT * FROM u", SqlStatement.INSERT, "u"),
        (
            "INSERT INTO t (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET a = 2",
            SqlStatement.INSERT,
            "t",
        ),
        ("CREATE TABLE t (id int)", SqlStatement.CREATE, "t"),
        ("CREATE VIEW v AS SELECT * FROM t", SqlStatement.CREATE, "t"),
        ("SELECT a FROM t", SqlStatement.SELECT, "t"),
    ],
    ids=[
        "drop",
        "truncate",
        "alter-add",
        "alter-drop-column",
        "delete",
        "update",
        "merge-update-insert",
        "insert",
        "insert-select",
        "on-conflict",
        "create-table",
        "create-view",
        "select",
    ],
)
def test_names_the_statement_and_its_table(sql: str, statement: SqlStatement, table: str) -> None:
    facts = read_sql(sql)

    assert facts.statement == statement
    assert table in facts.tables


@pytest.mark.parametrize(
    ("sql", "has_where"),
    [
        ("WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d", False),
        ("WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d WHERE id = 1", False),
        ("WITH d AS (DELETE FROM t WHERE id = 1 RETURNING *) SELECT * FROM d", True),
    ],
    ids=["no-where", "only-outer-where", "with-where"],
)
def test_finds_a_delete_inside_a_with(sql: str, has_where: bool) -> None:
    facts = read_sql(sql)

    assert facts.statement == SqlStatement.DELETE
    assert facts.has_where is has_where


@pytest.mark.parametrize(
    "condition",
    [
        "1=1",
        "true",
        "'a'='a'",
        '"a"="a"',
        "id = 1 OR 1=1",
        "id = 1 OR true",
        "NOT (id = 1 AND false)",
        "id = 1 || 1",
    ],
    ids=["one", "true", "strings", "double-quoted", "or-one", "or-true", "not-and", "pipes"],
)
@pytest.mark.parametrize(
    "start",
    ["DELETE FROM t WHERE ", "UPDATE t SET a = 1 WHERE ", "SELECT a FROM t WHERE "],
    ids=["delete", "update", "select"],
)
def test_counts_a_condition_that_limits_no_rows_as_no_where(start: str, condition: str) -> None:
    assert read_sql("".join([start, condition])).has_where is False


@pytest.mark.parametrize(
    "condition",
    [
        "id = 1",
        "id = 1 AND 1=1",
        "1=1 AND id = 1",
        "(id = 1)",
        "id IN (1,2)",
        "EXISTS (SELECT 1 FROM b WHERE b.id = t.id)",
        "id = 1 OR name = 'x'",
        "NOT id = 1",
        "NOT (id = 1 OR false)",
    ],
    ids=["equals", "and-true", "true-and", "brackets", "in", "exists", "or", "not", "not-or"],
)
@pytest.mark.parametrize(
    "start",
    ["DELETE FROM t WHERE ", "UPDATE t SET a = 1 WHERE ", "SELECT a FROM t WHERE "],
    ids=["delete", "update", "select"],
)
def test_counts_a_condition_that_names_a_column_as_a_where(start: str, condition: str) -> None:
    assert read_sql("".join([start, condition])).has_where is True


@pytest.mark.parametrize(
    "sql",
    [
        "DELETE FROM t",
        "UPDATE t SET a = 1",
        "UPDATE t SET a = (SELECT b FROM u WHERE u.id = 1)",
        "WITH a AS (DELETE FROM x RETURNING *) DELETE FROM y WHERE id = 1",
        "WITH a AS (DELETE FROM x WHERE id = 1 RETURNING *) DELETE FROM y",
        "SELECT a FROM t",
        "SELECT (SELECT a FROM u WHERE id = 1) FROM t",
        "SELECT * FROM (SELECT a FROM t WHERE id = 1) AS s",
        "SELECT a FROM t WHERE id = 1 UNION SELECT a FROM u",
        "SELECT a FROM t UNION ALL SELECT a FROM u WHERE id = 1",
        "SELECT a FROM t WHERE id = 1 EXCEPT SELECT a FROM u",
        "SELECT a FROM t WHERE id = 1 INTERSECT SELECT a FROM u",
    ],
    ids=[
        "delete",
        "update",
        "where-in-subquery",
        "first-delete-open",
        "second-delete-open",
        "select",
        "scalar-subquery",
        "derived-table",
        "union-second-open",
        "union-first-open",
        "except",
        "intersect",
    ],
)
def test_has_no_where_when_any_part_that_counts_lacks_one(sql: str) -> None:
    assert read_sql(sql).has_where is False


@pytest.mark.parametrize(
    "sql",
    [
        "(SELECT a FROM t WHERE id = 1)",
        "SELECT a FROM t WHERE id = 1 UNION SELECT a FROM u WHERE id = 2",
        "WITH a AS (DELETE FROM x WHERE id = 1 RETURNING *) DELETE FROM y WHERE id = 2",
    ],
    ids=["bracketed", "union-both", "two-deletes"],
)
def test_has_a_where_when_every_part_that_counts_has_one(sql: str) -> None:
    assert read_sql(sql).has_where is True


@pytest.mark.parametrize(
    "sql",
    [
        "DROP TABLE t",
        "TRUNCATE TABLE t",
        "INSERT INTO t SELECT * FROM u WHERE id = 1",
        "CREATE VIEW v AS SELECT * FROM t WHERE id = 1",
        "ALTER TABLE t DROP COLUMN c",
        "MERGE INTO t USING s ON t.id = s.id WHEN MATCHED THEN UPDATE SET a = 1",
    ],
    ids=["drop", "truncate", "insert", "create", "alter", "merge"],
)
def test_other_statements_never_have_a_where(sql: str) -> None:
    assert read_sql(sql).has_where is False


@pytest.mark.parametrize(
    "sql",
    ["DELETE FROM t # WHERE id = 1", "DELETE FROM t --x WHERE id = 1"],
    ids=["hash", "dashes"],
)
def test_a_where_that_one_dialect_reads_as_a_comment_never_counts(sql: str) -> None:
    try:
        facts = read_sql(sql)
    except EvaluationFailed:
        return

    assert (facts.statement, facts.has_where) == (SqlStatement.DELETE, False)


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT 1 # 2; DROP TABLE t; UPDATE t SET a = 1 WHERE CURRENT OF c",
        "SELECT 'a\\'; DROP TABLE t; -- '",
        "SELECT 1 /* /* */ ; DROP TABLE t -- */",
        "SELECT 1 --x; DROP TABLE t",
        "DELETE FROM t WHERE a = '\\' OR b = 'x'",
    ],
    ids=["hash-hides-the-rest", "backslash", "nested-comment", "dashes", "no-tokens-in-mysql"],
)
def test_fails_when_one_dialect_could_run_what_the_other_does_not_see(sql: str) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    "sql",
    [
        "/*/* */ SELECT 1 -- */ DELETE FROM users",
        "/* /* */ SELECT 1 -- */ DELETE FROM users",
        "/* /* */ ALTER TABLE x ADD y INT -- */ DELETE FROM users",
        "/* a /* b */ c */ SELECT a FROM t",
        "/*/ SELECT 1 */ SELECT a FROM t",
        "SELECT a FROM t /* x\n/* y */",
    ],
    ids=["no-space", "space", "worse-decoy", "well-nested", "slash", "at-the-end"],
)
def test_fails_for_a_comment_that_the_databases_end_in_different_places(sql: str) -> None:
    assert_fails(sql)


@pytest.mark.parametrize(
    "sql",
    ["/* app='x' */ SELECT a FROM t /* done */", "/**/ SELECT a FROM t", "/***/ SELECT a FROM t"],
    ids=["two-comments", "empty", "stars"],
)
def test_reads_a_text_with_plain_comments(sql: str) -> None:
    assert read_sql(sql) == SqlFacts(SqlStatement.SELECT, False, ("t",))


def test_fails_when_the_dialects_read_different_statements(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    answers = iter(
        [SqlFacts(SqlStatement.DELETE, False, ("t",)), SqlFacts(SqlStatement.ALTER, False, ("t",))]
    )
    monkeypatch.setattr(
        "policy_engine.domain.services.sql_guard._read_statement", lambda *_: next(answers)
    )

    assert_fails("SELECT 1")


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM ONLY (users)",
        "SELECT * FROM only(users)",
        "SELECT * FROM ONLY /* x */ (public.users)",
        "SELECT * FROM t JOIN ONLY (users) ON true",
        "SELECT a FROM t WHERE EXISTS (SELECT 1 FROM ONLY (users))",
        "DELETE FROM ONLY (users) WHERE id = 1",
        "UPDATE ONLY (users) SET a = 1 WHERE id = 1",
    ],
    ids=["plain", "no-space", "comment", "join", "subquery", "delete", "update"],
)
def test_fails_for_only_with_brackets_because_the_table_would_be_missed(sql: str) -> None:
    assert_fails(sql)


def test_reads_only_without_brackets() -> None:
    assert "users" in read_sql("SELECT * FROM ONLY users").tables


def test_uses_the_tables_of_both_dialects() -> None:
    facts = read_sql("SELECT a FROM t WHERE id IN (1 # (SELECT id FROM u)\n)")

    assert facts.tables == ("t", "u")


@pytest.mark.parametrize(
    ("sql", "expected"),
    [
        (
            "SELECT a FROM `x`.`Y` WHERE `id` = 1",
            SqlFacts(SqlStatement.SELECT, True, ("x.y", "y")),
        ),
        ("SELECT a FROM t WHERE c @> '{}'", SqlFacts(SqlStatement.SELECT, True, ("t",))),
        ("DELETE FROM t WHERE c @> '{}'", SqlFacts(SqlStatement.DELETE, True, ("t",))),
    ],
    ids=["only-mysql", "only-postgres", "only-postgres-delete"],
)
def test_one_dialect_decides_when_both_see_the_same_statement_words(
    sql: str, expected: SqlFacts
) -> None:
    assert read_sql(sql) == expected


@pytest.mark.parametrize("condition", ["id = 1 || 1", '"a" = "a"'], ids=["pipes", "quotes"])
def test_a_condition_that_mysql_reads_differently_is_no_where_when_mysql_cannot_be_read(
    condition: str,
) -> None:
    only_postgres = " AND c @> '{}'"
    deep = "(" * 41 + "1" + ")" * 41

    for sql in (
        "".join(["DELETE FROM t WHERE ", condition, only_postgres]),
        "".join(["DELETE FROM t WHERE ", condition, " AND ", deep, " = 1"]),
    ):
        try:
            assert read_sql(sql).has_where is False
        except EvaluationFailed:
            continue


@pytest.mark.parametrize(
    ("sql", "tables"),
    [
        ("SELECT a FROM Mydb.Public.Users", ("mydb.public.users", "public.users", "users")),
        ('SELECT a FROM "Public"."Users"', ("public.users", "users")),
        ("SELECT a FROM b JOIN a ON a.id = b.id", ("a", "b")),
        ("SELECT a FROM t WHERE id IN (SELECT id FROM t)", ("t",)),
        ("WITH d AS (SELECT * FROM b) SELECT * FROM d", ("b", "d")),
        ("DROP SCHEMA s", ("s",)),
    ],
    ids=["three-parts", "quoted", "sorted", "no-duplicates", "with-name", "schema"],
)
def test_lists_tables_in_lower_case_with_every_shorter_ending(
    sql: str, tables: tuple[str, ...]
) -> None:
    assert read_sql(sql).tables == tables


def test_lists_a_function_used_as_a_table() -> None:
    assert "pg_read_file" in read_sql("SELECT * FROM pg_read_file('/etc/passwd')").tables


def test_the_facts_cannot_be_changed() -> None:
    facts = read_sql("DELETE FROM t")
    attribute = "has_where"

    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(facts, attribute, True)


@pytest.mark.parametrize(
    "sql",
    [
        "",
        "SELECT PLANTED; DROP TABLE PLANTED",
        "SELECT 'PLANTED",
        "SELECT PLANTED PLANTED PLANTED",
        "CALL PLANTED()",
        "SELECT 1 /*! PLANTED */",
        "SELECT PLANTED\0",
        "DELETE FROM t WHERE a = '\\' OR PLANTED = 'x'",
    ],
    ids=[
        "empty",
        "two-statements",
        "no-tokens",
        "parse-error",
        "forbidden",
        "executable-comment",
        "control-character",
        "one-dialect",
    ],
)
def test_the_failure_holds_no_input(sql: str) -> None:
    with pytest.raises(EvaluationFailed) as caught:
        read_sql(sql)

    error = caught.value
    # Security: sqlglot's errors quote the SQL, so none may stay chained to ours.
    assert error.__cause__ is None
    assert error.__context__ is None
    shown = "".join([str(error), repr(error), *traceback.format_exception(error)])
    assert "planted" not in shown.lower()


@pytest.mark.parametrize(
    "value",
    [
        "SELECT a FROM t",
        "".join([as_text("SELECT a FROM t"), " "]),
        as_text("SELECT a FROM t").upper(),
        1,
        None,
        ["SELECT a FROM t"],
    ],
    ids=["plain-string", "joined", "upper-cased", "number", "none", "list"],
)
def test_fails_for_a_string_the_rule_put_together_itself(value: object) -> None:
    with pytest.raises(EvaluationFailed) as caught:
        SqlGuard().read(value)

    assert caught.value.__context__ is None


def test_reads_the_original_and_not_the_masked_text() -> None:
    facts = SqlGuard().read(MaskedText("SELECT a FROM t", "DELETE FROM u"))

    assert facts == SqlFacts(SqlStatement.DELETE, False, ("u",))


def test_reads_the_real_text_when_masking_would_move_a_comment() -> None:
    text = MaskedText(
        "DELETE FROM t --[EMAIL_1] WHERE id = 1", "DELETE FROM t --x@b.co WHERE id = 1"
    )

    try:
        facts = SqlGuard().read(text)
    except EvaluationFailed:
        return

    assert facts.has_where is False


def count_reads(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    seen: list[str] = []

    def counting(text: str) -> SqlFacts:
        seen.append(text)
        return read_sql(text)

    monkeypatch.setattr("policy_engine.domain.services.sql_guard.read_sql", counting)
    return seen


def test_reads_the_same_text_once(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = count_reads(monkeypatch)
    guard = SqlGuard()

    first = guard.read(MaskedText("one mask", "SELECT a FROM t"))
    second = guard.read(MaskedText("another mask", "SELECT a FROM t"))

    assert first == second
    assert seen == ["SELECT a FROM t"]


def test_reads_the_same_unreadable_text_once(monkeypatch: pytest.MonkeyPatch) -> None:
    seen = count_reads(monkeypatch)
    guard = SqlGuard()

    for _ in range(3):
        with pytest.raises(EvaluationFailed) as caught:
            guard.read(as_text("CALL drop_all()"))
        assert caught.value.__context__ is None

    assert seen == ["CALL drop_all()"]


@pytest.mark.parametrize(
    "first_four",
    [
        ["SELECT 1", "SELECT 2", "SELECT 3", "SELECT 4"],
        ["CALL a()", "CALL b()", "SELECT 3", "SELECT 4"],
    ],
    ids=["all-readable", "two-unreadable"],
)
def test_fails_for_a_fifth_different_text_while_the_first_four_keep_answering(
    first_four: list[str],
) -> None:
    guard = SqlGuard()
    for sql in first_four:
        if sql.startswith("SELECT"):
            guard.read(as_text(sql))
        else:
            with pytest.raises(EvaluationFailed):
                guard.read(as_text(sql))

    with pytest.raises(EvaluationFailed):
        guard.read(as_text("SELECT 5"))

    assert guard.read(as_text("SELECT 4")).statement == SqlStatement.SELECT
    assert SqlGuard().read(as_text("SELECT 5")).statement == SqlStatement.SELECT


FRAGMENTS = [
    "SELECT",
    "DELETE",
    "UPDATE",
    "INSERT",
    "DROP",
    "TABLE",
    "FROM",
    "WHERE",
    "WITH",
    "AS",
    "SET",
    "INTO",
    "OR",
    "NOT",
    "UNION",
    "CASE",
    "t",
    "1",
    "=",
    ",",
    ".",
    "(",
    ")",
    ";",
    "/*",
    "*/",
    "--",
    "#",
    "'",
    '"',
    "`",
    "$$",
    "\\",
    "\n",
]


@settings(deadline=None, max_examples=300)
@given(
    st.one_of(
        st.text(max_size=200),
        st.lists(st.sampled_from(FRAGMENTS), max_size=30).map(" ".join),
        st.lists(st.sampled_from(FRAGMENTS), max_size=30).map("".join),
    )
)
def test_any_text_either_fails_or_gives_a_known_statement_and_never_raises_anything_else(
    sql: str,
) -> None:
    try:
        facts = read_sql(sql)
    except EvaluationFailed:
        return

    assert facts.statement in DANGER
    assert isinstance(facts.has_where, bool)
    assert list(facts.tables) == sorted(set(facts.tables))


# No quoted value holds a space, so splitting at spaces never cuts a string.
PLAIN = [
    "DELETE FROM users",
    "DELETE FROM users WHERE id = 1",
    "DELETE FROM public.users WHERE true",
    "UPDATE users SET name = 'Ann'",
    "UPDATE users SET name = 'Ann' WHERE id = 1",
    "SELECT name FROM users WHERE id = 1",
    "DROP TABLE users",
    "WITH d AS (DELETE FROM users RETURNING *) SELECT * FROM d",
]
SEPARATORS = [" ", "\n", "\t", "/* x */", " -- x\n", "  ", "/* /* */", "/*/* */", " -- */\n"]


@pytest.mark.parametrize("sql", PLAIN)
def test_reads_every_statement_the_noise_property_starts_from(sql: str) -> None:
    assert "users" in read_sql(sql).tables


@settings(deadline=None, max_examples=300)
@given(sql=st.sampled_from(PLAIN), data=st.data())
def test_adding_comments_spaces_or_changing_case_never_makes_the_answer_weaker(
    sql: str, data: st.DataObject
) -> None:
    plain = read_sql(sql)
    parts: list[str] = []
    for word in sql.split(" "):
        if "'" not in word:
            upper = data.draw(st.lists(st.booleans(), min_size=len(word), max_size=len(word)))
            pairs = zip(word, upper, strict=True)
            word = "".join(c.upper() if up else c.lower() for c, up in pairs)
        if parts:
            parts.append(data.draw(st.sampled_from(SEPARATORS)))
        parts.append(word)

    try:
        noisy = read_sql("".join(parts))
    except EvaluationFailed:
        return

    assert DANGER.index(noisy.statement) <= DANGER.index(plain.statement)
    assert plain.has_where or not noisy.has_where
    assert set(noisy.tables) >= set(plain.tables)


@pytest.mark.parametrize(
    "piece",
    ["(", "NOT ", "a,", "'", "/*", "--", ";", '"', "$$", "1+", "CASE WHEN a THEN "],
    ids=[
        "brackets",
        "not",
        "commas",
        "quotes",
        "comments",
        "dashes",
        "semicolons",
        "double-quotes",
        "dollars",
        "plus",
        "case",
    ],
)
def test_answers_long_hostile_text_within_a_second(piece: str) -> None:
    sql = (piece * 10_000)[:10_000]
    started = time.perf_counter()

    try:
        read_sql(sql)
    except EvaluationFailed:
        pass

    assert time.perf_counter() - started < 1
