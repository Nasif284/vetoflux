"""What S2 relies on in cel-python. A failing test here means an upgrade changed the ground."""

import logging
import time

import celpy
import pytest
from celpy.adapter import json_to_cel
from celpy.celparser import CELParseError
from celpy.evaluation import CELEvalError
from lark import Token

FACTS = {
    "args": json_to_cel({"amount": 1000.5, "count": 5, "text": "5000"}),
    "tool": json_to_cel({"name": "search"}),
}


def evaluate(expression: str) -> object:
    """The interpreted runner: too slow for calls, but the yardstick for S2's own evaluator."""
    environment = celpy.Environment(runner_class=celpy.InterpretedRunner)
    return environment.program(environment.compile(expression)).evaluate(FACTS)


def test_the_parser_gives_a_tree_with_named_nodes_and_positions() -> None:
    tree = celpy.Environment().compile('tool.name == "x"\n  && has(args.a)')

    names = {str(node.data) for node in tree.iter_subtrees()}
    assert {"conditionaland", "relation_eq", "member_dot", "ident_arg", "literal"} <= names
    tokens = [token for token in tree.scan_values(lambda value: isinstance(value, Token))]
    assert [(token.type, str(token), token.line, token.column) for token in tokens][-2:] == [
        ("IDENT", "args", 2, 10),
        ("IDENT", "a", 2, 15),
    ]


@pytest.mark.parametrize("expression", ["", "args.a >", "a b", "a\0b", "[1,2,]"])
def test_a_syntax_error_has_its_own_class_and_a_position(expression: str) -> None:
    with pytest.raises(CELParseError) as caught:
        celpy.Environment().compile(expression)

    assert caught.value.line is not None
    assert caught.value.column is not None


# S2 must do these checks itself, because the parser accepts the text.
@pytest.mark.parametrize("expression", [r'"\q" == "a"', "99999999999999999999999 > 1", "for == 1"])
def test_the_parser_accepts_bad_escapes_huge_numbers_and_reserved_words(expression: str) -> None:
    celpy.Environment().compile(expression)


@pytest.mark.parametrize("expression", ["(" * 2000 + "1" + ")" * 2000, "!" * 4000 + "true"])
def test_deep_nesting_parses_within_a_second_but_breaks_a_recursive_walk(expression: str) -> None:
    started = time.monotonic()

    tree = celpy.Environment().compile(expression)

    assert time.monotonic() - started < 1
    # So S2 has to check the depth without recursion before it walks a tree.
    with pytest.raises(RecursionError):
        str(tree)


def test_the_parser_logs_nothing_of_the_rule(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)

    celpy.Environment().compile('args.text == "private text"')

    assert "private text" not in caplog.text


@pytest.mark.parametrize(
    ("expression", "expected"),
    [
        ("args.amount > 1000", True),
        ("has(args.missing)", False),
        ("has(args.missing) && args.missing > 1", False),
        ("false && args.missing > 1", False),
        ("args.missing > 1 && false", False),
        ("args.missing > 1 || true", True),
    ],
)
def test_the_interpreted_runner_follows_cel(expression: str, expected: bool) -> None:
    assert bool(evaluate(expression)) is expected


@pytest.mark.parametrize(
    "expression", ["args.missing > 1", "args.missing > 1 && true", "args.text > 1000"]
)
def test_a_missing_argument_or_a_wrong_type_is_an_error(expression: str) -> None:
    with pytest.raises(CELEvalError):
        evaluate(expression)


# S2's evaluator differs here on purpose: it compares numbers by value (spec §4.4).
@pytest.mark.parametrize("expression", ["args.count > 4.5", "args.count == 5.0"])
def test_a_whole_number_against_a_decimal_is_an_error_in_cel_python(expression: str) -> None:
    with pytest.raises(CELEvalError):
        evaluate(expression)
