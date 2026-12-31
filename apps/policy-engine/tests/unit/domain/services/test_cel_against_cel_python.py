"""cel-python's interpreted runner is the yardstick for S2's own evaluator (spec §4.4)."""

import celpy
import pytest
from celpy.adapter import json_to_cel
from celpy.celtypes import BoolType
from celpy.evaluation import CELEvalError
from hypothesis import assume, given, settings
from hypothesis import strategies as st

from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services.cel_fields import FIELDS, CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.value_objects.json_document import JsonValue

FAILS = "fails"
CRASHES = "crashes"
ENVIRONMENT = celpy.Environment(runner_class=celpy.InterpretedRunner)


def facts(args: dict[str, JsonValue]) -> CallFacts:
    empty: dict[type, JsonValue] = {str: "", bool: False, list: [], float: 0.0}
    roots = {root: {name: empty[kind] for name, kind in f.items()} for root, f in FIELDS.items()}
    return {**roots, "args": args}


def ours(expression: str, args: dict[str, JsonValue]) -> bool | str:
    try:
        return CelRule.build(expression).is_match(facts(args), SqlGuard())
    except EvaluationFailed:
        return FAILS


def theirs(expression: str, args: dict[str, JsonValue]) -> bool | str:
    program = ENVIRONMENT.program(ENVIRONMENT.compile(expression))
    try:
        result = program.evaluate({"args": json_to_cel(args)})
    except CELEvalError:
        return FAILS
    except Exception:
        # A raw TypeError or IndexError from its own code: it gives no answer to compare with.
        return CRASHES
    # A value that is not a boolean matches no rule in S2, so it is a failure.
    return bool(result) if isinstance(result, BoolType) else FAILS


# Every intended difference; the generator below never makes these.
DIFFERENCES: dict[str, tuple[str, dict[str, JsonValue], bool | str, bool | str]] = {
    # Numbers compare by value.
    "whole-against-decimal": ("args.a == 5.0", {"a": 5}, True, FAILS),
    "whole-ordered-against-decimal": ("args.a > 4.5", {"a": 5}, True, FAILS),
    # Security: in Python True == 1, so booleans never meet numbers.
    "bool-equals-number": ("args.a == 1", {"a": True}, FAILS, True),
    "bool-ordered-against-number": ("args.a > 0", {"a": True}, FAILS, True),
    "bool-in-order": ("args.a > false", {"a": True}, FAILS, True),
    "bool-as-index": ("args.a[args.i] == 2", {"a": [1, 2], "i": True}, FAILS, True),
    # Two different types never compare.
    "bool-against-text": ('args.a == "x"', {"a": True}, FAILS, False),
    "bool-against-text-in-list": ('args.a == ["x"]', {"a": [True]}, FAILS, False),
    "bool-in-text-list": ('args.a in ["x"]', {"a": True}, FAILS, False),
    # null compares with every type.
    "number-against-null": ("args.a == null", {"a": 5}, False, FAILS),
    "number-unlike-null": ("args.a != null", {"a": 5}, True, FAILS),
    "list-unlike-null": ("args.a != null", {"a": []}, True, FAILS),
    "object-unlike-null": ("args.a != null", {"a": {}}, True, FAILS),
    "negative-index": ("args.a[-1] == 2", {"a": [1, 2]}, FAILS, True),
    "text-index": ('args.a[0] == "a"', {"a": "ab"}, FAILS, True),
    "text-in-text": ('"a" in args.a', {"a": "ab"}, FAILS, True),
    "has-below-missing": ("has(args.a.b)", {}, FAILS, False),
    "has-below-number": ("has(args.a.b)", {"a": 1}, FAILS, False),
    "contains-on-list": ('args.a.contains("x")', {"a": ["x"]}, FAILS, True),
    "size-of-null": ("size(args.a) == 0", {"a": None}, FAILS, True),
    "int-of-spaced-text": ("int(args.a) == 5", {"a": " 5"}, FAILS, True),
    "int-of-underscore": ("int(args.a) == 10", {"a": "1_0"}, FAILS, True),
    "int-of-plus": ("int(args.a) == 5", {"a": "+5"}, FAILS, True),
    "int-of-hex": ("int(args.a) == 16", {"a": "0x10"}, FAILS, True),
    "int-of-bool": ("int(args.a) == 1", {"a": True}, FAILS, True),
    "double-of-bool": ("double(args.a) == 1.0", {"a": True}, FAILS, True),
    "double-of-infinity": ("double(args.a) > 0.0", {"a": "inf"}, FAILS, True),
    "double-of-spaced-text": ("double(args.a) > 0.0", {"a": " 1"}, FAILS, True),
    "string-of-bool": ('string(args.a) == "true"', {"a": True}, True, False),
    "string-of-decimal": ('string(args.a) == "1.5"', {"a": 1.5}, FAILS, True),
    "string-of-null": ('string(args.a) != "x"', {"a": None}, FAILS, True),
    "macro-over-text": ("args.a.all(i, true)", {"a": "ab"}, FAILS, True),
    "exists-one-without-boolean": ("args.a.exists_one(i, i)", {"a": [1, 2]}, FAILS, False),
    "filter-without-boolean": ("args.a.filter(i, i) == []", {"a": [0]}, FAILS, True),
    "false-before-a-broken-macro": ("false && args.a.all(i, true)", {"a": 1}, False, CRASHES),
    # It never absorbs an error from filter, map or exists_one; CEL lets one side decide.
    "false-before-a-failing-exists-one": (
        "false && args.a.exists_one(i, i > 0)",
        {"a": ["x"]},
        False,
        FAILS,
    ),
    "false-before-two-errors": ("false && (args.a == null && 0 == [])", {}, False, CRASHES),
}


@pytest.mark.parametrize("name", DIFFERENCES)
def test_differs_from_cel_python_only_on_purpose(name: str) -> None:
    expression, args, expected, cel_python = DIFFERENCES[name]

    assert ours(expression, args) == expected
    assert theirs(expression, args) == cel_python


def small_lists(items: st.SearchStrategy[JsonValue]) -> st.SearchStrategy[list[JsonValue]]:
    return st.lists(items, max_size=3)


INTS: st.SearchStrategy[JsonValue] = st.integers(-3, 3)
FLOATS: st.SearchStrategy[JsonValue] = st.sampled_from([-1.9, 0.0, 1.5, 2.0, 2.7])
# No spaces, "+", "_" or letters of "inf" and "nan": int() and double() differ on those.
TEXTS: st.SearchStrategy[JsonValue] = st.text("ab12-", max_size=3)
BOOLS: st.SearchStrategy[JsonValue] = st.booleans()
OBJECTS: st.SearchStrategy[JsonValue] = st.dictionaries(
    st.sampled_from(["ab", "b", "12"]), st.integers(-3, 3), max_size=3
)
KINDS: dict[str, st.SearchStrategy[JsonValue]] = {
    "int": INTS,
    "float": FLOATS,
    "str": TEXTS,
    "bool": BOOLS,
    "null": st.none(),
    "ints": small_lists(INTS),
    "texts": small_lists(TEXTS),
    "mixed": small_lists(st.one_of(st.integers(-3, 3), st.text("ab12-", max_size=2))),
    "obj": OBJECTS,
}
# Each kind has its own name, so an expression knows what it compares; "gone" is never there.
ARGUMENTS = st.builds(
    lambda optional, obj: {**optional, "o": obj},
    st.fixed_dictionaries({}, optional={k: v for k, v in KINDS.items() if k != "obj"}),
    OBJECTS,
)
LITERALS = {
    "int": ["0", "1", "-2"],
    "float": ["0.0", "1.5", "-1.9"],
    "str": ['""', '"a"', '"12"', '"-"'],
    "bool": ["true", "false"],
    "null": ["null"],
    "ints": ["[]", "[0, 1]"],
    "texts": ["[]", '["a", "12"]'],
}
NAMES = {**{kind: f"args.{kind}" for kind in KINDS}, "obj": "args.o"}


def value(kind: str) -> st.SearchStrategy[str]:
    return st.sampled_from([NAMES[kind], "args.gone", *LITERALS.get(kind, [])])


def joined(template: str, *parts: st.SearchStrategy[str]) -> st.SearchStrategy[str]:
    return st.tuples(*parts).map(lambda found: template.format(*found))


def comparisons(left: str, right: str, operators: list[str]) -> st.SearchStrategy[str]:
    return joined("{} {} {}", value(left), st.sampled_from(operators), value(right))


EQUALITY = ["==", "!="]
ORDER = ["<", "<=", ">", ">="]
# Pairs where both give an answer, then pairs where both fail.
EQUAL_PAIRS = [(k, k) for k in ("int", "float", "str", "bool", "null", "ints", "texts", "obj")]
NULL_PAIRS = [(k, "null") for k in ("str", "bool")]
# Only "==": cel-python fails "!=" between these and null.
EQUAL_TO_NULL_PAIRS = [(k, "null") for k in ("ints", "texts", "obj")]
WRONG_PAIRS = [("int", "str"), ("int", "ints"), ("str", "texts"), ("float", "obj")]
ORDERED_PAIRS = [("int", "int"), ("float", "float"), ("str", "str")]
ITEM_PAIRS = [("int", "ints"), ("str", "texts"), ("str", "obj"), ("int", "mixed")]
WRONG_ITEM_PAIRS = [("int", "texts"), ("str", "ints"), ("str", "mixed"), ("str", "int")]
RANGES = ["args.ints", "args.texts", "args.mixed", "args.o", "args.gone"]
SIZED = ["str", "ints", "texts", "mixed", "obj", "int", "bool"]


def pairs(options: list[tuple[str, str]], operators: list[str]) -> st.SearchStrategy[str]:
    return st.sampled_from(options).flatmap(lambda pair: comparisons(*pair, operators))


ATOMS = st.one_of(
    pairs(EQUAL_PAIRS + NULL_PAIRS + WRONG_PAIRS, EQUALITY),
    pairs(EQUAL_TO_NULL_PAIRS, ["=="]),
    pairs(ORDERED_PAIRS + WRONG_PAIRS, ORDER),
    st.sampled_from(ITEM_PAIRS + WRONG_ITEM_PAIRS).flatmap(
        lambda pair: joined("{} in {}", value(pair[0]), value(pair[1]))
    ),
    st.sampled_from(sorted(NAMES.values())),
    st.sampled_from(["true", "false", "has(args.gone)", "has(args.o.ab)", "has(args.o.zz)"]),
    st.sampled_from(sorted(NAMES.values())).map(lambda name: f"has({name})"),
    joined(
        "{}.{}({})",
        st.sampled_from(["args.str", "args.int", "args.gone"]),
        st.sampled_from(["startsWith", "endsWith", "contains"]),
        st.one_of(value("str"), value("int")),
    ),
    st.sampled_from(SIZED).flatmap(lambda kind: joined("size({}) > 1", value(kind))),
    joined("args.ints[{}] == {}", st.sampled_from("0123"), value("int")),
    joined("args.o[{}] == {}", value("str"), value("int")),
    st.sampled_from(["int", "float", "str", "ints"]).flatmap(
        lambda kind: joined("int({}) > 0", value(kind))
    ),
    st.sampled_from(["int", "float", "str", "obj"]).flatmap(
        lambda kind: joined("double({}) > 0.5", value(kind))
    ),
    st.sampled_from(["int", "str"]).flatmap(
        lambda kind: joined("string({}) == {}", value(kind), value("str"))
    ),
)
CONDITIONS = st.sampled_from(
    ["i > 0", 'i == "a"', 'i != "12"', "i in args.ints", "i == args.int", "false && i"]
)
QUANTIFIERS = joined(
    "{}.{}(i, {})", st.sampled_from(RANGES), st.sampled_from(["all", "exists"]), CONDITIONS
)
STRICT_MACROS = st.one_of(
    joined("{}.exists_one(i, {})", st.sampled_from(RANGES), CONDITIONS),
    joined("size({}.filter(i, {})) > 0", st.sampled_from(RANGES), CONDITIONS),
    joined("size({}.map(i, {})) > 1", st.sampled_from(RANGES), CONDITIONS),
)


def combined(children: st.SearchStrategy[str]) -> st.SearchStrategy[str]:
    return st.one_of(
        joined("({}) && ({})", children, children),
        joined("({}) || ({})", children, children),
        joined("!({})", children),
    )


PLAIN = st.recursive(ATOMS, combined, max_leaves=4)
# At most one macro per rule; the strict ones stay out of && and ||, see DIFFERENCES.
EXPRESSIONS = st.one_of(
    PLAIN,
    joined("({}) && ({})", QUANTIFIERS, PLAIN),
    joined("({}) || ({})", PLAIN, QUANTIFIERS),
    joined("!({})", QUANTIFIERS),
    STRICT_MACROS,
    joined("!({})", STRICT_MACROS),
)


@settings(max_examples=600, deadline=None)
@given(EXPRESSIONS, ARGUMENTS)
def test_answers_as_cel_python_or_both_fail(expression: str, args: dict[str, JsonValue]) -> None:
    expected = theirs(expression, args)
    assume(expected != CRASHES)

    assert ours(expression, args) == expected


FRAGMENTS = [
    *["args", "tool", "sql", "i", ".", "a", "name", "(", ")", "[", "]", "{", "}", ",", ":", "?"],
    *["==", "!=", "<", ">=", "&&", "||", "!", "-", "+", "*", " in ", " ", "\n", "//", "\\", "\0"],
    *['"', "'", "r", "b", "u", "1", "1.5", "1e9", "0x", "true", "null", "has", "size", "int"],
    *["all", "map", "filter", "statement", "tables", "startsWith", "matches", "é", "\U0001f600"],
]
ANY_TEXT = st.one_of(
    st.text(max_size=80),
    st.lists(st.sampled_from(FRAGMENTS), max_size=30).map("".join),
    EXPRESSIONS,
)


@settings(max_examples=600, deadline=None)
@given(ANY_TEXT, ARGUMENTS)
def test_any_text_builds_or_is_refused_and_never_raises_anything_else(
    expression: str, args: dict[str, JsonValue]
) -> None:
    try:
        rule = CelRule.build(expression)
    except RuleRefused:
        return

    try:
        assert type(rule.is_match(facts(args), SqlGuard())) is bool
    except EvaluationFailed:
        pass
