import traceback

import pytest

from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.cel_fields import FIELDS, CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.value_objects.json_document import JsonValue
from policy_engine.domain.value_objects.masked_text import MaskedText

FAILS = "fails"
type Case = tuple[str, dict[str, JsonValue], bool | str]


def facts(args: dict[str, JsonValue]) -> CallFacts:
    empty: dict[type, JsonValue] = {str: "", bool: False, list: [], float: 0.0}
    roots = {root: {name: empty[kind] for name, kind in f.items()} for root, f in FIELDS.items()}
    return {**roots, "args": args}


def outcome(rule: CelRule, call: CallFacts, sql: SqlGuard | None = None) -> bool | str:
    try:
        result = rule.is_match(call, sql or SqlGuard())
    except EvaluationFailed as error:
        # Security: a chained error would carry argument values into a traceback.
        assert error.__cause__ is None
        assert error.__context__ is None
        return FAILS
    assert type(result) is bool
    return result


def run(expression: str, args: dict[str, JsonValue]) -> bool | str:
    return outcome(CelRule.build(expression), facts(args))


def check(case: Case) -> None:
    expression, args, expected = case
    assert run(expression, args) == expected


@pytest.mark.parametrize(
    "case",
    [
        ("args.a > 4.5", {"a": 5}, True),
        ("args.a == 5.0", {"a": 5}, True),
        ("args.a == 5", {"a": 5.0}, True),
        ("args.a != 5.0", {"a": 5}, False),
        ("args.a > 1000", {"a": 1000}, False),
        ("args.a > 1000", {"a": 1000.5}, True),
        ("args.a >= 1000", {"a": 1000}, True),
        ("args.a < 1000", {"a": 1000.5}, False),
        ("args.a <= 1000", {"a": 1000.5}, False),
        ("args.a > 1000.5", {"a": 1001}, True),
        ("args.a == -1", {"a": -1}, True),
        ("args.a < args.b", {"a": "a", "b": "b"}, True),
        ("args.a == args.b", {"a": "a", "b": "b"}, False),
        ("args.a == args.b", {"a": True, "b": True}, True),
        ("args.a != args.b", {"a": True, "b": False}, True),
        ("args.a == [1, 2]", {"a": [1.0, 2.0]}, True),
        ("args.a == [1, 2]", {"a": [2, 1]}, False),
        ("args.a == [1, 2]", {"a": [1]}, False),
        ("args.a == args.b", {"a": {"k": 1}, "b": {"k": 1.0}}, True),
        ("args.a == args.b", {"a": {"k": 1}, "b": {"j": 1}}, False),
    ],
)
def test_compares_numbers_by_value_and_equal_types(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "case",
    [
        ("args.a > false", {"a": True}, FAILS),
        ("args.a < args.a", {"a": True}, FAILS),
        ("args.a == 1", {"a": True}, FAILS),
        ("args.a != 1", {"a": True}, FAILS),
        ("args.a < 2", {"a": True}, FAILS),
        ("args.a == true", {"a": 1}, FAILS),
        ("args.a == false", {"a": 0.0}, FAILS),
        ("args.a == 1", {"a": "1"}, FAILS),
        ("args.a != 1", {"a": "1"}, FAILS),
        ("args.a < 2", {"a": "1"}, FAILS),
        ('args.a == "true"', {"a": True}, FAILS),
        ('args.a == "x"', {"a": ["x"]}, FAILS),
        ("args.a == 1", {"a": {"k": 1}}, FAILS),
        ("args.a == [1]", {"a": [True]}, FAILS),
        ("args.a != [1]", {"a": [True]}, FAILS),
        ('args.a == ["1"]', {"a": [1]}, FAILS),
        ("args.a == args.b", {"a": {"k": 1}, "b": {"k": True}}, FAILS),
        ("args.a == args.b", {"a": [[1]], "b": [[True]]}, FAILS),
        ("args.a < args.a", {"a": [1]}, FAILS),
        ("args.a < args.a", {"a": {}}, FAILS),
        ("args.a > 1", {"a": None}, FAILS),
    ],
)
def test_fails_when_two_types_meet_in_a_comparison(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "value",
    [5, 1.5, "x", True, [], {}],
    ids=["int", "float", "text", "bool", "list", "object"],
)
def test_null_compares_with_every_type(value: JsonValue) -> None:
    assert run("args.a == null", {"a": value}) is False
    assert run("args.a != null", {"a": value}) is True


def test_null_equals_null() -> None:
    assert run("args.a == null", {"a": None}) is True
    assert run("args.a != null", {"a": None}) is False


@pytest.mark.parametrize(
    "case",
    [
        ("false && args.x", {}, False),
        ("args.x && false", {}, False),
        ("true || args.x", {}, True),
        ("args.x || true", {}, True),
        ("args.x && true && false", {}, False),
        ("args.x || false || true", {}, True),
        ("false && args.s", {"s": "yes"}, False),
        ("args.s || true", {"s": "yes"}, True),
        ("args.x && true", {}, FAILS),
        ("true && args.x", {}, FAILS),
        ("args.x || false", {}, FAILS),
        ("false || args.x", {}, FAILS),
        ("args.x && args.x", {}, FAILS),
        ("args.s && true", {"s": "yes"}, FAILS),
        ("args.s || false", {"s": 1}, FAILS),
        ("!args.s", {"s": "yes"}, FAILS),
        ("!args.s", {"s": None}, FAILS),
        ("!args.x", {}, FAILS),
        ("!args.a", {"a": False}, True),
        ("!!args.a", {"a": False}, False),
        ("args.a && args.b || args.c", {"a": True, "b": False, "c": True}, True),
    ],
)
def test_and_and_or_let_one_side_decide_and_fail_for_every_other_error(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "case",
    [
        ("args.nope == 1", {}, FAILS),
        ("args.nope == null", {}, FAILS),
        ("args.a.b == 1", {"a": {}}, FAILS),
        ("args.a.b == 1", {"a": 1}, FAILS),
        ("args.a.b == 1", {"a": {"b": 1}}, True),
        ("has(args.a)", {}, False),
        ("has(args.a)", {"a": 1}, True),
        ("has(args.a)", {"a": None}, True),
        ("has(args.a.b)", {}, FAILS),
        ("has(args.a.b)", {"a": 1}, FAILS),
        ("has(args.a.b)", {"a": "b"}, FAILS),
        ("has(args.a.b)", {"a": ["b"]}, FAILS),
        ("has(args.a.b)", {"a": None}, FAILS),
        ("has(args.a.b)", {"a": {}}, False),
        ("has(args.a.b)", {"a": {"b": None}}, True),
        ('args["x-y"] == 1', {"x-y": 1}, True),
        ('"x-y" in args', {"x-y": 1}, True),
        ('"nope" in args', {"x-y": 1}, False),
    ],
)
def test_a_missing_argument_fails_and_has_tells_if_it_is_there(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "case",
    [
        ("args.l[0] == 1", {"l": [1, 2]}, True),
        ("args.l[1] == 2", {"l": [1, 2]}, True),
        ("args.l[2] == 1", {"l": [1, 2]}, FAILS),
        ("args.l[-1] == 2", {"l": [1, 2]}, FAILS),
        ("args.l[args.i] == 2", {"l": [1, 2], "i": -1}, FAILS),
        ("args.l[1.5] == 2", {"l": [1, 2]}, FAILS),
        ('args.l["0"] == 1', {"l": [1, 2]}, FAILS),
        ("args.l[args.i] == 2", {"l": [1, 2], "i": True}, FAILS),
        ('args.o["k"] == 1', {"o": {"k": 1}}, True),
        ('args.o["j"] == 1', {"o": {"k": 1}}, FAILS),
        ("args.o[0] == 1", {"o": {"0": 1}}, FAILS),
        ('args.s[0] == "a"', {"s": "ab"}, FAILS),
        ("args.n[0] == 1", {"n": 1}, FAILS),
    ],
)
def test_an_index_is_a_position_in_a_list_or_a_key_of_an_object(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "case",
    [
        ("1 in args.l", {"l": [1, 2]}, True),
        ("1.0 in args.l", {"l": [1]}, True),
        ("3 in args.l", {"l": [1, 2]}, False),
        ("1 in args.l", {"l": []}, False),
        ("1 in args.l", {"l": ["a", 1]}, True),
        ("1 in args.l", {"l": [1, "a"]}, True),
        ("1 in args.l", {"l": ["a", 2]}, FAILS),
        ("1 in args.l", {"l": [True]}, FAILS),
        ("true in args.l", {"l": [1]}, FAILS),
        ('"k" in args.o', {"o": {"k": 1}}, True),
        ('"j" in args.o', {"o": {"k": 1}}, False),
        ("1 in args.o", {"o": {"1": 1}}, FAILS),
        ('"a" in args.s', {"s": "abc"}, FAILS),
        ('"a" in args.n', {"n": None}, FAILS),
    ],
)
def test_in_looks_in_a_list_or_at_the_keys_of_an_object(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "case",
    [
        ("size(args.a) == 5", {"a": "héllo"}, True),
        ("args.a.size() == 1", {"a": "\U0001f600"}, True),
        ("size(args.a) == 2", {"a": [1, 2]}, True),
        ("args.a.size() == 1", {"a": {"k": 1}}, True),
        ("size(args.a) == 1", {"a": 1}, FAILS),
        ("size(args.a) == 1", {"a": True}, FAILS),
        ("size(args.a) == 0", {"a": None}, FAILS),
        ('args.a.startsWith("ab")', {"a": "abc"}, True),
        ('args.a.endsWith("bc")', {"a": "abc"}, True),
        ('args.a.contains("b")', {"a": "abc"}, True),
        ('args.a.contains("z")', {"a": "abc"}, False),
        ('args.a.startsWith("a")', {"a": 1}, FAILS),
        ('args.a.contains("a")', {"a": ["a"]}, FAILS),
        ('args.a.contains("a")', {"a": {"a": 1}}, FAILS),
        ("args.a.endsWith(args.b)", {"a": "abc", "b": 1}, FAILS),
    ],
)
def test_size_and_the_text_functions(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "case",
    [
        ("int(args.a) == 1", {"a": 1.9}, True),
        ("int(args.a) == -1", {"a": -1.9}, True),
        ("int(args.a) == 5", {"a": 5}, True),
        ("int(args.a) == -12", {"a": "-12"}, True),
        ("int(args.a) == 5", {"a": " 5"}, FAILS),
        ("int(args.a) == 5", {"a": "5\n"}, FAILS),
        ("int(args.a) == 5", {"a": "+5"}, FAILS),
        ("int(args.a) == 10", {"a": "1_0"}, FAILS),
        ("int(args.a) == 3", {"a": "\u0663"}, FAILS),
        ("int(args.a) == 5", {"a": "5.0"}, FAILS),
        ("int(args.a) == 16", {"a": "0x10"}, FAILS),
        ("int(args.a) == 0", {"a": ""}, FAILS),
        ("int(args.a) == 0", {"a": "-"}, FAILS),
        ("int(args.a) == 1", {"a": True}, FAILS),
        ("int(args.a) == 0", {"a": None}, FAILS),
        ("int(args.a) == 1", {"a": [1]}, FAILS),
        ("int(args.a) > 0", {"a": 1e19}, FAILS),
        ("int(args.a) > 0", {"a": "9223372036854775808"}, FAILS),
        ("int(args.a) > 0", {"a": "9" * 10_000}, FAILS),
        ("double(args.a) == 1.5", {"a": "1.5"}, True),
        ("double(args.a) == -2.0", {"a": "-2"}, True),
        ("double(args.a) == 3.0", {"a": 3}, True),
        ("double(args.a) > 0.0", {"a": "nan"}, FAILS),
        ("double(args.a) > 0.0", {"a": "inf"}, FAILS),
        ("double(args.a) > 0.0", {"a": "1_0"}, FAILS),
        ("double(args.a) > 0.0", {"a": " 1"}, FAILS),
        ("double(args.a) > 0.0", {"a": ""}, FAILS),
        ("double(args.a) > 0.0", {"a": True}, FAILS),
        ("double(args.a) > 0.0", {"a": "9" * 400}, FAILS),
        ('string(args.a) == "abc"', {"a": "abc"}, True),
        ('string(args.a) == "-5"', {"a": -5}, True),
        ('string(args.a) == "true"', {"a": True}, True),
        ('string(args.a) == "false"', {"a": False}, True),
        ('string(args.a) == "1.5"', {"a": 1.5}, FAILS),
        ('string(args.a) == "5"', {"a": 5.0}, FAILS),
        ('string(args.a) == "null"', {"a": None}, FAILS),
        ('string(args.a) == ""', {"a": []}, FAILS),
    ],
)
def test_int_double_and_string_convert_only_what_is_certain(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    ("literal", "expected"),
    [
        (r'"\x41\101\u00e9\U0001f600"', "AA\u00e9\U0001f600"),
        (r'"\n\"\\"', '\n"\\'),
        (r'r"a\n"', "a\\n"),
        ("'//'", "//"),
    ],
    ids=["codes", "signs", "raw", "no-comment"],
)
def test_reads_the_escapes_in_a_text(literal: str, expected: str) -> None:
    assert run(f"args.a == {literal}", {"a": expected}) is True


PRICES: dict[str, JsonValue] = {"items": [{"price": 4}, {"price": 6}, {"price": 7}, {"price": 9}]}


@pytest.mark.parametrize(
    "case",
    [
        ("args.l.all(i, i > 0)", {"l": [1, 2]}, True),
        ("args.l.all(i, i > 1)", {"l": [1, 2]}, False),
        ("args.l.all(i, i > 0)", {"l": []}, True),
        ("args.l.exists(i, i > 1)", {"l": [1, 2]}, True),
        ("args.l.exists(i, i > 0)", {"l": []}, False),
        ("args.l.exists_one(i, i > 1)", {"l": [1, 2]}, True),
        ("args.l.exists_one(i, i > 0)", {"l": [1, 2]}, False),
        ("args.l.filter(i, i > 1) == [2, 3]", {"l": [1, 2, 3]}, True),
        ("args.l.map(i, i > 1) == [false, true]", {"l": [1, 2]}, True),
        ("size(args.items.filter(i, i.price > 5)) > 2", PRICES, True),
        ("args.items.map(i, i.price) == [4, 6, 7, 9]", PRICES, True),
        ('args.o.all(k, k != "z")', {"o": {"a": 1, "b": 2}}, True),
        ('args.o.exists_one(k, k == "b")', {"o": {"a": 1, "b": 2}}, True),
        ('args.o.filter(k, k == "b") == ["b"]', {"o": {"a": 1, "b": 2}}, True),
        ('args.o.map(k, k) == ["a", "b"]', {"o": {"a": 1, "b": 2}}, True),
        ("args.l.exists(i, has(i.x))", {"l": [{}, {"x": 1}]}, True),
        ("args.l.exists(i, has(i.x))", {"l": [1]}, FAILS),
        ("args.l.exists(i, i == args.w)", {"l": [1, 2], "w": 2}, True),
    ],
)
def test_the_macros_go_over_a_list_or_the_keys_of_an_object(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "case",
    [
        ("args.l.all(i, i > 0)", {"l": [1, "x", 0]}, False),
        ("args.l.all(i, i > 0)", {"l": [1, "x"]}, FAILS),
        ("args.l.exists(i, i > 0)", {"l": ["x", 1]}, True),
        ("args.l.exists(i, i > 0)", {"l": ["x", 0]}, FAILS),
        ("args.l.exists_one(i, i > 0)", {"l": [1, 2, "x"]}, FAILS),
        ("args.l.filter(i, i > 0) == []", {"l": [0, "x"]}, FAILS),
        ("args.l.map(i, i > 0) == []", {"l": [1, "x"]}, FAILS),
        ("args.l.map(i, i.x) == []", {"l": [{}]}, FAILS),
        ("args.l.all(i, i)", {"l": [1]}, FAILS),
        ("args.l.exists(i, i)", {"l": ["a"]}, FAILS),
        ("args.l.exists_one(i, i)", {"l": [1]}, FAILS),
        ("args.l.filter(i, i) == []", {"l": [1]}, FAILS),
        ("args.l.all(i, true)", {"l": "ab"}, FAILS),
        ("args.l.all(i, true)", {"l": 1}, FAILS),
        ("args.l.exists(i, true)", {"l": None}, FAILS),
        ("args.l.filter(i, true) == []", {}, FAILS),
        ("false && args.l.all(i, true)", {"l": 1}, False),
    ],
)
def test_an_error_inside_a_macro(case: Case) -> None:
    check(case)


@pytest.mark.parametrize(
    "expression",
    [
        "args.l.all(i, i < 0)",
        "args.l.exists(i, i == 0)",
        "args.l.exists_one(i, i == 0)",
        "size(args.l.filter(i, i == 0)) == 1",
        "size(args.l.map(i, i)) > 0",
    ],
    ids=["all", "exists", "exists-one", "filter", "map"],
)
def test_a_macro_over_1001_items_fails_the_rule(expression: str) -> None:
    assert run(expression, {"l": list(range(1000))}) is not FAILS
    assert run(expression, {"l": list(range(1001))}) == FAILS
    assert run(expression, {"l": {str(i): i for i in range(1001)}}) == FAILS


def masked(sql: str, shown: str | None = None) -> MaskedText:
    return MaskedText(sql if shown is None else shown, sql)


@pytest.mark.parametrize(
    "case",
    [
        ('sql.statement(args.q) == "delete"', {"q": masked("DELETE FROM users")}, True),
        ("sql.has_where(args.q)", {"q": masked("DELETE FROM users")}, False),
        ("sql.has_where(args.q)", {"q": masked("DELETE FROM users WHERE id = 1")}, True),
        ('"users" in sql.tables(args.q)', {"q": masked("SELECT a FROM public.Users")}, True),
        ('"orders" in sql.tables(args.q)', {"q": masked("SELECT a FROM users")}, False),
        (
            'sql.statement(args.q) == "delete"',
            {"q": masked("DELETE FROM users", "SELECT 1")},
            True,
        ),
        ('sql.statement(args.o.q) == "drop"', {"o": {"q": masked("DROP TABLE t")}}, True),
        ('sql.statement(string(args.q)) == "delete"', {"q": masked("DELETE FROM t")}, True),
        (
            'args.l.exists(i, sql.statement(i) == "drop")',
            {"l": [masked("SELECT 1"), masked("DROP TABLE t")]},
            True,
        ),
        ('sql.statement("SELECT 1") == "select"', {}, FAILS),
        ('sql.statement(args.q) == "select"', {"q": "SELECT 1"}, FAILS),
        ('sql.statement(args.q) == "select"', {"q": 1}, FAILS),
        ('sql.statement(args.q) == "select"', {}, FAILS),
        ('sql.statement(args.q) == "select"', {"q": masked("SELECT 1; SELECT 2")}, FAILS),
        ("sql.has_where(args.q)", {"q": masked("not sql at all")}, FAILS),
        ('"t" in sql.tables(args.q)', {"q": masked("")}, FAILS),
    ],
)
def test_the_sql_functions_read_the_original_text(case: Case) -> None:
    check(case)


def test_sql_after_a_false_and_is_not_read() -> None:
    sql = SqlGuard()
    skipped = CelRule.build('false && sql.statement(args.q) == "select"')
    reading = CelRule.build('sql.statement(args.q) == "select"')

    assert outcome(skipped, facts({"q": masked("SELECT 0")}), sql) is False
    # A guard reads four different texts per call, so a fourth one fails if q was read.
    for number in range(1, 5):
        assert outcome(reading, facts({"q": masked(f"SELECT {number}")}), sql) is True


@pytest.mark.parametrize(
    ("expression", "expected"),
    [
        ('args.t == "[EMAIL_1]"', True),
        ('args.t == "a@b.co"', False),
        ('args.t.contains("@")', False),
        ('args.t.startsWith("[EMAIL")', True),
        ("size(args.t) == 9", True),
        ('string(args.t) == "[EMAIL_1]"', True),
        ("args.t in args.seen", True),
    ],
)
def test_text_rules_see_the_masked_text(expression: str, expected: bool) -> None:
    args: dict[str, JsonValue] = {"t": MaskedText("[EMAIL_1]", "a@b.co"), "seen": ["[EMAIL_1]"]}

    assert run(expression, args) is expected


@pytest.mark.parametrize(
    ("expression", "call"),
    [
        ('tool.name == "x"', {}),
        ('tool.name == "x"', {"tool": {}}),
        ("args.a == 1", {}),
        ("has(args.a)", {}),
        ("size(pii.kinds) == 0", {"pii": {}}),
    ],
    ids=["no-root", "no-field", "no-args", "has-no-args", "no-list"],
)
def test_fails_when_a_fact_is_missing(expression: str, call: CallFacts) -> None:
    assert outcome(CelRule.build(expression), call) == FAILS


def test_reads_the_fields_of_the_call() -> None:
    call = facts({})
    call["tool"] |= {"name": "refund", "writes_data": True}
    call["pii"] |= {"kinds": ["EMAIL"]}
    call["cost"] |= {"estimate_usd": 2.5}
    rule = CelRule.build(
        'tool.name == "refund" && tool.writes_data && "EMAIL" in pii.kinds && cost.estimate_usd > 2'
    )

    assert outcome(rule, call) is True


@pytest.mark.parametrize("value", ["yes", 1, 0, None, [], {}])
def test_fails_when_the_result_is_not_true_or_false(value: JsonValue) -> None:
    assert run("args.flag", {"flag": value}) == FAILS


def test_a_rule_built_once_answers_each_call() -> None:
    rule = CelRule.build("args.a > 1000")

    for _ in range(500):
        assert outcome(rule, facts({"a": 1001})) is True
        assert outcome(rule, facts({"a": 1})) is False


@pytest.mark.parametrize(
    "args",
    [{"a": "PLANTED"}, {"a": {"PLANTED": 1}}, {"a": "1", "PLANTED": 2}],
    ids=["text", "key", "name"],
)
def test_an_error_shows_no_expression_and_no_value(args: dict[str, JsonValue]) -> None:
    rule = CelRule.build('int(args.a) == 1 && args.missing == "PLANTED"')

    with pytest.raises(EvaluationFailed) as caught:
        rule.is_match(facts(args), SqlGuard())

    shown = "".join(
        [str(caught.value), repr(caught.value), *traceback.format_exception(caught.value)]
    )
    assert "PLANTED" not in shown.replace(__file__, "")
    assert "PLANTED" not in repr(rule)
