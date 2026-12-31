import time
import traceback

import pytest

from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services import cel_rule
from policy_engine.domain.services.cel_rule import CelRule


def refused(expression: str) -> RuleRefused:
    with pytest.raises(RuleRefused) as caught:
        CelRule.build(expression)
    # Security: a chained parser error would carry the expression into a traceback.
    assert caught.value.__cause__ is None
    assert caught.value.__context__ is None
    return caught.value


def assert_refused(expression: str, code: RuleProblemCode) -> None:
    assert refused(expression).code == code


def chain(part: str, count: int, operator: str = "||") -> str:
    return f" {operator} ".join([part] * count)


def right_nested(depth: int) -> str:
    return "args.a && (" * depth + "args.b" + ")" * depth


def of_bytes(length: int, character: str = "a") -> str:
    shell = 'args.a == ""'
    room = length - len(shell)
    size = len(character.encode())
    return f'args.a == "{character * (room // size)}{"a" * (room % size)}"'


@pytest.mark.parametrize(
    "expression",
    [
        "",
        "   ",
        "args.a >",
        "a b",
        "args.a == 1;",
        "(true",
        'args.a == "x',
        "args.a == 1 = 2",
        "[1,2,] == args.a ==",
        "true\0false",
    ],
    ids=[
        "empty",
        "spaces",
        "open-comparison",
        "two-words",
        "semicolon",
        "open-bracket",
        "open-string",
        "single-equals",
        "trailing-operator",
        "nul",
    ],
)
def test_refuses_text_the_parser_refuses(expression: str) -> None:
    assert_refused(expression, RuleProblemCode.SYNTAX)


@pytest.mark.parametrize(
    ("expression", "line", "column"),
    [("true &&\n  )", 2, 3), ('tool.name == "x" &&\n  a b', 2, 5)],
    ids=["bracket", "second-word"],
)
def test_a_syntax_error_has_the_line_and_column(expression: str, line: int, column: int) -> None:
    error = refused(expression)

    assert (error.code, error.line, error.column) == (RuleProblemCode.SYNTAX, line, column)


@pytest.mark.parametrize(
    "expression",
    [
        r'args.a == "\q"',
        r"args.a == '\x4'",
        r'args.a == "\ud800"',
        r'args.a == "\U00110000"',
        r'args.a == r"\" || args.b == "x"',
        "99999999999999999999999 > 1",
        "9223372036854775808 > 1",
        "-9223372036854775809 < 1",
        "args.a > 1e999",
        "args.a == 1u",
        'args.a == b"a"',
        'args.a == """a"""',
        "args.a == '''a'''",
        "args.l.all(for, true)",
        "args.l.exists(tool, true)",
        "args.l.filter(args, true) == []",
        "args.l.map(sql, 1) == []",
    ],
    ids=[
        "bad-escape",
        "short-hex-escape",
        "half-a-surrogate-pair",
        "no-such-character",
        "quote-in-raw-text",
        "huge-integer",
        "over-64-bits",
        "under-64-bits",
        "infinite-decimal",
        "unsigned",
        "bytes",
        "triple-double",
        "triple-single",
        "reserved-variable",
        "variable-named-tool",
        "variable-named-args",
        "variable-named-sql",
    ],
)
def test_refuses_what_the_parser_lets_through(expression: str) -> None:
    assert_refused(expression, RuleProblemCode.SYNTAX)


@pytest.mark.parametrize(
    "expression",
    [
        r'args.a == "a\nb\t\"\'\\"',
        r'args.a == "é\x41"',
        "args.a < 9223372036854775807",
        "args.a > -9223372036854775808",
        "args.a > -1.5e3",
        "args.a == null",
    ],
    ids=["escapes", "code-escapes", "largest", "smallest", "negative-decimal", "null"],
)
def test_builds_the_literals_at_the_edge(expression: str) -> None:
    CelRule.build(expression)


@pytest.mark.parametrize(
    "expression",
    [of_bytes(4096), of_bytes(4096, "é")],
    ids=["ascii", "two-byte-characters"],
)
def test_builds_an_expression_of_4096_bytes(expression: str) -> None:
    assert len(expression.encode()) == 4096

    CelRule.build(expression)


@pytest.mark.parametrize(
    "expression",
    [
        of_bytes(4097),
        of_bytes(4097, "é"),
        f"args.a in [{', '.join(['1'] * 400)}]",
        chain("args.x", 400),
        "[" * 25 + "1" + "]" * 25 + " == args.a",
        "!" * 25 + "args.a",
        right_nested(30),
        "[" * 2000 + "]" * 2000 + " == args.a",
        "!" * 4000 + "true",
        right_nested(250),
        "args.a.all(i, args.b.all(j, j))",
        "args.a.exists(i, i) && args.b.exists(j, j)",
        "args.a.map(i, i).filter(j, j) == []",
        "size(args.a.filter(i, i)) == size(args.b.map(i, i))",
        "args.a.exists_one(i, i) || args.a.all(i, i)",
    ],
    ids=[
        "4097-bytes",
        "4097-bytes-under-4096-characters",
        "400-elements",
        "400-operands",
        "25-lists",
        "25-nots",
        "30-right-nested",
        "2000-lists",
        "4000-nots",
        "250-right-nested",
        "nested-macros",
        "two-macros",
        "chained-macros",
        "two-macros-in-comparison",
        "exists-one-and-all",
    ],
)
def test_refuses_an_expression_that_is_too_complex(expression: str) -> None:
    assert_refused(expression, RuleProblemCode.TOO_COMPLEX)


@pytest.mark.parametrize(
    "expression",
    [
        chain("args.x", 60),
        chain("args.x", 60, "&&"),
        f"args.a in [{', '.join(['1'] * 100)}]",
        "[" * 10 + "1" + "]" * 10 + " == args.a",
        "!" * 10 + "args.a",
        "(" * 30 + "args.a" + ")" * 30,
        right_nested(10),
    ],
    ids=[
        "or-chain",
        "and-chain",
        "100-elements",
        "10-lists",
        "10-nots",
        "30-round-brackets",
        "10-right-nested",
    ],
)
def test_builds_under_the_limits(expression: str) -> None:
    CelRule.build(expression)


@pytest.mark.parametrize(
    ("allowed", "too_much"),
    [
        # Besides the numbers: the comparison, the list, args and args.a.
        (f"args.a in [{', '.join(['1'] * 296)}]", f"args.a in [{', '.join(['1'] * 297)}]"),
        # Besides the "!": args.a and args.
        ("!" * 18 + "args.a", "!" * 19 + "args.a"),
    ],
    ids=["300-nodes", "20-levels"],
)
def test_the_limits_are_exact(allowed: str, too_much: str) -> None:
    CelRule.build(allowed)

    assert_refused(too_much, RuleProblemCode.TOO_COMPLEX)


@pytest.mark.parametrize(
    "expression",
    [
        'tol.name == "x"',
        'tool.nme == "x"',
        "tool",
        "tool == args.a",
        'tool["name"] == "x"',
        'tool.name.x == "x"',
        "has(tool.name)",
        "has(model.name)",
        "now == args.a",
        ".args.a == 1",
        'args.a == "x" && session.user == "y"',
        "args.l.all(i, j > 0)",
    ],
    ids=[
        "root",
        "field",
        "root-alone",
        "root-compared",
        "index-on-root",
        "below-a-field",
        "has-tool",
        "has-model",
        "now",
        "leading-dot",
        "second-operand",
        "unbound-variable",
    ],
)
def test_refuses_an_unknown_field(expression: str) -> None:
    assert_refused(expression, RuleProblemCode.UNKNOWN_FIELD)


@pytest.mark.parametrize(
    ("expression", "line", "column"),
    [
        ('tol.name == "x"', 1, 1),
        ('tool.nme == "x"', 1, 6),
        ('tool.name.x == "x"', 1, 11),
        ("true && now", 1, 9),
        ('true &&\n  tool.nme == "x"', 2, 8),
    ],
    ids=["root", "field", "below-a-field", "name", "second-line"],
)
def test_an_unknown_field_has_the_position_of_the_wrong_name(
    expression: str, line: int, column: int
) -> None:
    error = refused(expression)

    assert (error.code, error.line, error.column) == (RuleProblemCode.UNKNOWN_FIELD, line, column)


@pytest.mark.parametrize(
    "expression",
    [
        'tool.name.matches("a.*")',
        'matches(args.a, "a")',
        'timestamp("2026-01-01T00:00:00Z") == args.a',
        'duration("1s") == args.a',
        "args.a.getHours() > 1",
        'type(args.a) == "x"',
        "dyn(args.a) == 1",
        "sql.drop(args.q)",
        "unknown(args.a)",
        "size() > 1",
        "size(args.a, args.b) > 1",
        "args.a.startsWith()",
        "int() == 1",
        'startsWith(args.a, "x")',
        "sql.has_where()",
        'sql.statement(args.q, "x") == "drop"',
        "args.a + 1 == 2",
        "args.a - 1 == 2",
        "args.a * 2 == 2",
        "args.a / 2 == 2",
        "args.a % 2 == 0",
        "-args.a == 1",
        "args.a ? true : false",
        '{"a": 1} == args.m',
        "has(args)",
        'has(args["a"])',
        "has(args.a, args.b)",
        "has(args.a[0])",
        "args.l.map(i, true, i) == []",
        "args.l.all(i) == true",
    ],
    ids=[
        "matches",
        "matches-global",
        "timestamp",
        "duration",
        "get-hours",
        "type",
        "dyn",
        "sql-drop",
        "unknown",
        "size-nothing",
        "size-two",
        "starts-with-nothing",
        "int-nothing",
        "starts-with-global",
        "has-where-nothing",
        "statement-two",
        "add",
        "subtract",
        "multiply",
        "divide",
        "modulo",
        "minus-field",
        "conditional",
        "map-literal",
        "has-root",
        "has-index",
        "has-two",
        "has-list-item",
        "three-argument-map",
        "all-one-argument",
    ],
)
def test_refuses_what_is_not_on_the_allowlist(expression: str) -> None:
    assert_refused(expression, RuleProblemCode.UNKNOWN_FUNCTION)


@pytest.mark.parametrize(
    "expression",
    [
        "tool.name",
        "cost.estimate_usd",
        "pii.kinds",
        "1",
        '"true"',
        "[true]",
        "size(args.a)",
        "int(args.a)",
        "double(args.a)",
        "string(args.a)",
        "sql.statement(args.q)",
        "sql.tables(args.q)",
        "args.l.map(i, i)",
        "args.l.filter(i, true)",
        "tool.name && true",
        "true || 1",
        "!tool.name",
        "args.a && size(args.b)",
        "args.l.all(i, 1)",
        'args.l.exists(i, "x")',
        "args.l.exists_one(i, 1)",
        "args.l.filter(i, 1) == []",
    ],
    ids=[
        "string-field",
        "double-field",
        "list-field",
        "number",
        "string",
        "list",
        "size",
        "int",
        "double",
        "to-string",
        "statement",
        "tables",
        "map",
        "filter",
        "and-operand",
        "or-operand",
        "not-operand",
        "right-operand",
        "all-condition",
        "exists-condition",
        "exists-one-condition",
        "filter-condition",
    ],
)
def test_refuses_what_is_certainly_not_true_or_false(expression: str) -> None:
    assert_refused(expression, RuleProblemCode.NOT_BOOLEAN)


@pytest.mark.parametrize(
    "expression",
    [
        "true",
        "args.flag",
        "!args.flag",
        "args.a.b && true",
        "args.items[0]",
        'args["x-y"] || false',
        "has(args.a)",
        "has(args.a.b)",
        "args.l.exists(i, has(i.x))",
        "args.l.all(i, i)",
        "size(args.l.map(i, i.price)) > 0",
        'sql.has_where(args.q) && "users" in sql.tables(args.q)',
    ],
    ids=[
        "true",
        "argument",
        "not-argument",
        "nested-argument",
        "item",
        "key",
        "has",
        "has-nested",
        "has-on-variable",
        "variable-as-condition",
        "map",
        "sql",
    ],
)
def test_builds_what_only_the_call_can_decide(expression: str) -> None:
    CelRule.build(expression)


@pytest.mark.parametrize(
    "expression",
    [
        'agent.name == "a" && agent.environment == "production"',
        'call.kind == "tool"',
        'tool.name == "a" && tool.upstream == "b"',
        "tool.reads_private && tool.reads_untrusted && tool.sends_external",
        "tool.writes_data || tool.can_receive_pii",
        'session.id == "s" && session.read_private && session.read_untrusted',
        'pii.found && "EMAIL" in pii.kinds',
        'model.provider == "p" && model.name == "m"',
        "cost.estimate_usd > 1.5",
    ],
    ids=[
        "agent",
        "call",
        "tool-names",
        "tool-reads",
        "tool-writes",
        "session",
        "pii",
        "model",
        "cost",
    ],
)
def test_builds_every_documented_field(expression: str) -> None:
    CelRule.build(expression)


@pytest.mark.parametrize(
    "expression",
    [
        'args.a == "PLANTED" &&',
        r'args.a == "PLANTED\q"',
        'args.a == "PLANTED" && PLANTED',
        'PLANTED(args.a) == "PLANTED"',
        '"PLANTED"',
    ],
    ids=["syntax", "escape", "field", "function", "not-boolean"],
)
def test_an_error_never_quotes_the_expression(expression: str) -> None:
    error = refused(expression)

    shown = "".join([str(error), repr(error), *traceback.format_exception(error)])
    assert "PLANTED" not in shown.replace(__file__, "")


def test_a_built_rule_does_not_show_its_expression() -> None:
    assert "PLANTED" not in repr(CelRule.build('args.a == "PLANTED"'))


@pytest.mark.parametrize(
    "unit",
    ["(", "[", "!", "a.", "true&&", '"', "a?", "1,", "//"],
    ids=["round", "square", "not", "dots", "ands", "quotes", "questions", "commas", "slashes"],
)
def test_hostile_text_ends_within_a_second(unit: str) -> None:
    expression = (unit * 4096)[:4096]
    started = time.monotonic()

    refused(expression)

    assert time.monotonic() - started < 1


@pytest.mark.parametrize(
    "expression",
    [
        "args.a == 1",
        'args["a"] == 1',
        "has(args.a)",
        '"a" in args',
        "size(args) > 0",
        "args.size() > 0",
        "args.l.all(i, i)",
        "pii.kinds.exists(k, k == args.a)",
        "sql.has_where(args.q)",
        "tool.writes_data && args.a",
        "[args] == [null]",
    ],
    ids=[
        "member",
        "index",
        "has",
        "in",
        "size",
        "size-method",
        "macro-group",
        "macro-body",
        "sql",
        "second-operand",
        "in-a-list",
    ],
)
def test_knows_that_a_rule_reads_the_arguments(expression: str) -> None:
    assert CelRule.build(expression).reads_arguments is True


@pytest.mark.parametrize(
    "expression",
    [
        "true",
        'tool.name == "args"',
        'tool.name == "args.amount"',
        'pii.kinds.exists(k, k.args == "x")',
        "pii.kinds.all(k, has(k.args))",
        'pii.kinds[0].args == "x"',
    ],
    ids=["constant", "text", "text-with-a-dot", "below-a-variable", "has-below", "below-an-item"],
)
def test_knows_that_a_rule_does_not_read_the_arguments(expression: str) -> None:
    assert CelRule.build(expression).reads_arguments is False


@pytest.mark.parametrize(
    ("expression", "column"),
    [
        ('sql.statement(args.q) == "DELETE"', 26),
        ('"DELETE" == sql.statement(args.q)', 1),
        ('sql.statement(args.q) != "DELETE"', 26),
        ('sql.statement(args.q) in ["delete", "DROP"]', 37),
        ('has(args.q) && !(sql.statement(args.q) == "remove")', 43),
        ('"Users" in sql.tables(args.q)', 1),
        ('sql.tables(args.q).exists(t, t == "Users")', 35),
        ('agent.environment == "prod"', 22),
        ('call.kind == "TOOL"', 14),
        ('"email" in pii.kinds', 1),
        ('"INJECTION_PHRASE" in pii.kinds', 1),
        ('pii.kinds.exists(k, k == "email")', 26),
        ('pii.kinds.exists(k, k in ["EMAIL", "PAN"])', 36),
        ('pii.kinds[0] == "email"', 17),
        ('pii.kinds == ["email"]', 15),
    ],
)
def test_finds_a_text_that_a_field_never_holds(expression: str, column: int) -> None:
    assert CelRule.build(expression).impossible_value == (1, column)


def test_places_an_impossible_value_on_its_line_and_names_the_first_one() -> None:
    rule = CelRule.build('tool.writes_data &&\n  call.kind == "x" && call.kind == "y"')

    assert rule.impossible_value == (2, 16)


@pytest.mark.parametrize(
    "expression",
    [
        'sql.statement(args.q) in ["delete", "drop", "select"]',
        '"public.users" in sql.tables(args.q)',
        'agent.environment == "production" || agent.environment != "staging"',
        'call.kind == "tool" || call.kind == "model"',
        '"EMAIL" in pii.kinds && pii.kinds.exists(k, k == "IN_PAN")',
        'pii.kinds.exists(k, k == "CARD" && tool.name == "anything")',
        'tool.name == "DELETE"',
        'args.statement == "DELETE"',
        "sql.statement(args.q) == args.expected",
        'args.list.exists(k, k == "email")',
        'pii.kinds.exists(k, k == "CARD") && args.k == "card"',
        "size(pii.kinds) == 2",
    ],
)
def test_accepts_every_text_that_a_field_can_hold(expression: str) -> None:
    assert CelRule.build(expression).impossible_value is None


def bracketed(body: str, depth: int) -> str:
    """Round brackets add two tokens each, and neither nodes nor levels."""
    return "(" * depth + body + ")" * depth


def assert_over_the_token_limit(expression: str, line: int, column: int) -> None:
    error = refused(expression)

    assert (error.code, error.line, error.column) == (RuleProblemCode.TOO_COMPLEX, line, column)


def test_the_token_limit_is_600() -> None:
    assert cel_rule.MAX_TOKENS == 600


def test_builds_600_tokens_and_refuses_601_at_the_place_of_the_601st() -> None:
    CelRule.build(bracketed("!args.a", 298))

    too_much = bracketed("!!args.a", 298)

    assert_over_the_token_limit(too_much, 1, len(too_much))


def test_places_the_601st_token_on_its_line() -> None:
    expression = "(" * 300 + "\ntrue\n" + ")" * 300

    assert_over_the_token_limit(expression, 3, 300)


@pytest.mark.parametrize(
    "literal",
    [
        '"' + "a" * 3000 + '"',
        '"' + "( a && b ) " * 200 + '"',
        "'" + "( a && b ) " * 200 + "'",
        r'"a\"b\\"',
        r"'a\'b\\'",
        '"it\'s // no comment ("',
        r'r"\"',
        r"r'\'",
        "1.5e+10",
        "0x1F",
    ],
    ids=[
        "long",
        "full-of-words",
        "single-quoted",
        "escapes",
        "single-quoted-escapes",
        "slashes",
        "raw",
        "raw-single-quoted",
        "decimal",
        "hex",
    ],
)
def test_a_literal_is_one_token_whatever_it_holds(literal: str) -> None:
    # args[x] is four tokens, so the whole text has 600.
    CelRule.build(bracketed(f"args[{literal}]", 298))

    too_much = bracketed(f"!args[{literal}]", 298)

    assert_over_the_token_limit(too_much, 1, len(too_much))


def test_comments_and_spaces_are_no_tokens() -> None:
    comment = "// ( ) && \" '\n"
    padding = "  \t\n" + comment * 20
    CelRule.build(padding + bracketed(f"  !args . a  {padding}", 298) + padding)

    too_much = comment + bracketed("!!args.a", 298)

    assert_over_the_token_limit(too_much, 2, len(too_much) - len(comment))


@pytest.mark.parametrize(
    "expression",
    [
        "(" * 700,
        "(" * 700 + " a b",
        bracketed("true", 2000),
        "!" * 2000 + "true",
    ],
    ids=["unclosed", "syntax-error-after-the-limit", "2000-brackets", "2000-nots"],
)
def test_refuses_over_600_tokens_as_too_complex(expression: str) -> None:
    assert_over_the_token_limit(expression, 1, 601)


def test_refuses_1000_indexes_at_the_601st_token() -> None:
    # "args.a" is three tokens and six characters; every token after it is one character.
    assert_over_the_token_limit("args.a" + "[0]" * 1000, 1, 6 + (601 - 3))


def test_an_unreadable_character_before_the_601st_token_stays_a_syntax_error() -> None:
    error = refused("true &&\n  #" + bracketed("true", 400))

    assert (error.code, error.line, error.column) == (RuleProblemCode.SYNTAX, 2, 3)


@pytest.mark.parametrize(
    "expression",
    [bracketed("true", 300), bracketed("true", 2000), "args.a" + "[0]" * 1000],
    ids=["601-tokens", "2000-brackets", "1000-indexes"],
)
def test_never_gives_the_parser_a_text_over_the_token_limit(
    monkeypatch: pytest.MonkeyPatch, expression: str
) -> None:
    parsed: list[str] = []
    compile_text = cel_rule.PARSER.compile

    def recording(text: str) -> object:
        parsed.append(text)
        return compile_text(text)

    # Parsing is slow and cannot be interrupted, so the count has to come first.
    monkeypatch.setattr(cel_rule.PARSER, "compile", recording)

    refused(expression)

    assert expression not in parsed


@pytest.mark.parametrize(
    "expression",
    [chain("args.a == 1", 71, "&&"), f"args.a in [{', '.join(['1'] * 290)}]"],
    ids=["71-comparisons", "290-numbers"],
)
def test_builds_a_long_honest_rule_under_the_token_limit(expression: str) -> None:
    CelRule.build(expression)
