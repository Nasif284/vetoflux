"""Turns a parsed rule into small functions, once per policy. Calls then only run the functions."""

from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field
from typing import NoReturn

from lark import Token, Tree

from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.enums.sql_statement import SqlStatement
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services import cel_values as values
from policy_engine.domain.services.cel_fields import FIELDS, POSSIBLE_VALUES, CallFacts, CanBe
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.services.work_limit import WorkLimit
from policy_engine.domain.value_objects.json_document import JsonValue

type Node = Tree[Token]

MAX_MACRO_ITEMS = 200

# The grammar puts these around every expression. With one child they mean nothing.
WRAPPERS = frozenset(
    {
        "expr",
        "conditionalor",
        "conditionaland",
        "relation",
        "addition",
        "multiplication",
        "unary",
        "member",
        "primary",
        "paren_expr",
    }
)
MACROS = frozenset({"all", "exists", "exists_one", "filter", "map"})
RESERVED_WORDS = frozenset(
    "as break const continue else for function if import in let loop package namespace return "
    "var void while".split()
)
# A variable called `tool` would hide the real tool from the rest of the rule.
NOT_A_VARIABLE = RESERVED_WORDS | FIELDS.keys() | {"args", "sql"}

type Compare = Callable[[JsonValue, JsonValue, WorkLimit], bool]

COMPARISONS: dict[str, Compare] = {
    "relation_eq": values.are_equal,
    "relation_ne": lambda left, right, limit: not values.are_equal(left, right, limit),
    "relation_lt": values.is_less,
    "relation_le": lambda left, right, limit: not values.is_less(right, left, limit),
    "relation_gt": lambda left, right, limit: values.is_less(right, left, limit),
    "relation_ge": lambda left, right, limit: not values.is_less(left, right, limit),
    "relation_in": values.is_in,
}
LOOKS_FOR_A_VALUE = frozenset({"relation_eq", "relation_ne", "relation_in"})
CONVERSIONS: dict[str, tuple[Callable[[JsonValue], JsonValue], type]] = {
    "size": (values.size, int),
    "int": (values.to_int, int),
    "double": (values.to_double, float),
    "string": (values.to_string, str),
}
TEXT_CHECKS: dict[str, Compare] = {
    "startsWith": values.starts_with,
    "endsWith": values.ends_with,
    "contains": values.contains,
}
SQL_FUNCTIONS: dict[str, tuple[Callable[[SqlGuard, JsonValue], JsonValue], type]] = {
    "statement": (lambda sql, query: sql.read(query).statement.value, str),
    "has_where": (lambda sql, query: sql.read(query).has_where, bool),
    "tables": (lambda sql, query: list(sql.read(query).tables), list),
}
SQL_POSSIBLE_VALUES: dict[str, CanBe] = {
    "statement": frozenset(SqlStatement).__contains__,
    # The SQL guard gives every table name in lower case.
    "tables": lambda name: name == name.lower(),
}


@dataclass(slots=True)
class Scope:
    """What one run of a rule can read."""

    facts: CallFacts
    sql: SqlGuard
    # The value of the macro variable. One is enough: a rule has at most one macro.
    item: JsonValue = None
    limit: WorkLimit = field(default_factory=WorkLimit)


type Run = Callable[[Scope], JsonValue]


@dataclass(frozen=True)
class Part:
    run: Run
    # The type of the result, or None when only the call decides, as for args.amount.
    kind: type | None
    # None when the value can be any text.
    can_be: CanBe | None = None
    # The fixed texts the rule's author wrote here, alone or in a list.
    texts: tuple[tuple[str, Token], ...] = ()


@dataclass(frozen=True)
class BuiltRule:
    run: Run
    # Line and column of the first text that is compared with a field that never holds it.
    impossible_value: tuple[int, int] | None


def build_rule(tree: Node) -> BuiltRule:
    """Raises RuleRefused for everything that is not on the allowlist."""
    builder = _Builder()
    run = builder.build_boolean(tree)
    return BuiltRule(run, min(builder.impossible_values, default=None))


def unwrap(node: Node) -> Node:
    while node.data in WRAPPERS and len(node.children) == 1:
        node = _tree(node.children[0])
    return node


def refuse(code: RuleProblemCode, near: Node | Token) -> NoReturn:
    word = near if isinstance(near, Token) else _first_word(near)
    if word is None:
        raise RuleRefused(code, 1, 1)
    raise RuleRefused(code, word.line or 1, word.column or 1)


class _Builder:
    def __init__(self) -> None:
        self._has_macro = False
        self._variable: str | None = None
        self._variable_can_be: CanBe | None = None
        self.impossible_values: list[tuple[int, int]] = []

    def build_boolean(self, node: Node) -> Run:
        part = self._build(node)
        if part.kind not in (bool, None):
            refuse(RuleProblemCode.NOT_BOOLEAN, node)
        return part.run

    def _build(self, node: Node) -> Part:
        node = unwrap(node)
        match str(node.data):
            case "conditionaland" | "conditionalor":
                return self._logic(node)
            case "unary" if _tree(node.children[0]).data == "unary_not":
                return self._not(node)
            case "relation":
                return self._comparison(node)
            case "ident":
                return self._name(_word(node.children[0]))
            case "member_dot":
                return self._member(node)
            case "member_index":
                return self._index(node)
            case "literal":
                return _literal(_word(node.children[0]))
            case "list_lit":
                return self._list(node)
            case "ident_arg":
                return self._function(node)
            case "member_dot_arg":
                return self._method(node)
            case "dot_ident":
                refuse(RuleProblemCode.UNKNOWN_FIELD, node)
            case _:
                refuse(RuleProblemCode.UNKNOWN_FUNCTION, node)

    def _logic(self, node: Node) -> Part:
        runs = [self.build_boolean(operand) for operand in _operands(node)]
        decisive = node.data == "conditionalor"
        return Part(lambda scope: _decide((_truth(run, scope) for run in runs), decisive), bool)

    def _not(self, node: Node) -> Part:
        run = self.build_boolean(_tree(node.children[1]))
        return Part(lambda scope: not values.boolean(run(scope)), bool)

    def _comparison(self, node: Node) -> Part:
        operation = _tree(node.children[0])
        compare = COMPARISONS[operation.data]
        left = self._build(_tree(operation.children[0]))
        right = self._build(_tree(node.children[1]))
        if operation.data in LOOKS_FOR_A_VALUE:
            self._note_impossible_values(left, right)
            self._note_impossible_values(right, left)
        read_left, read_right = left.run, right.run
        return Part(lambda scope: compare(read_left(scope), read_right(scope), scope.limit), bool)

    def _note_impossible_values(self, value: Part, other: Part) -> None:
        if value.can_be is None:
            return
        for text, word in other.texts:
            if not value.can_be(text):
                self.impossible_values.append((word.line or 1, word.column or 1))

    def _name(self, name: Token) -> Part:
        if name == self._variable:
            return Part(lambda scope: scope.item, None, self._variable_can_be)
        if name == "args":
            return Part(lambda scope: scope.facts["args"], dict)
        refuse(RuleProblemCode.UNKNOWN_FIELD, name)

    def _member(self, node: Node) -> Part:
        owner, name = unwrap(_tree(node.children[0])), _word(node.children[1])
        if owner.data == "ident" and str(owner.children[0]) in FIELDS:
            return _field(str(owner.children[0]), name)
        run, key = self._owner(owner, name, (dict,)).run, str(name)
        return Part(lambda scope: values.member(run(scope), key), None)

    def _owner(self, node: Node, name: Node | Token, kinds: tuple[type, ...]) -> Part:
        part = self._build(node)
        if part.kind not in (*kinds, None):
            refuse(RuleProblemCode.UNKNOWN_FIELD, name)
        return part

    def _index(self, node: Node) -> Part:
        owner = self._owner(_tree(node.children[0]), node, (dict, list))
        read_owner, index = owner.run, self._build(_tree(node.children[1])).run
        return Part(
            lambda scope: values.item_at(read_owner(scope), index(scope)), None, owner.can_be
        )

    def _list(self, node: Node) -> Part:
        items = [self._build(item) for item in _expressions(node.children)]
        runs = [item.run for item in items]
        texts = tuple(text for item in items for text in item.texts)
        return Part(lambda scope: [run(scope) for run in runs], list, texts=texts)

    def _function(self, node: Node) -> Part:
        name, arguments = _word(node.children[0]), _expressions(node.children[1:])
        if len(arguments) != 1:
            refuse(RuleProblemCode.UNKNOWN_FUNCTION, name)
        if name == "has":
            return self._has(name, unwrap(arguments[0]))
        return self._conversion(name, arguments[0])

    def _has(self, has: Token, node: Node) -> Part:
        if node.data != "member_dot":
            refuse(RuleProblemCode.UNKNOWN_FUNCTION, has)
        name = _word(node.children[1])
        run, key = self._owner(_tree(node.children[0]), name, (dict,)).run, str(name)
        return Part(lambda scope: values.has_member(run(scope), key), bool)

    def _conversion(self, name: Token, argument: Node) -> Part:
        if name not in CONVERSIONS:
            refuse(RuleProblemCode.UNKNOWN_FUNCTION, name)
        convert, kind = CONVERSIONS[name]
        run = self._build(argument).run
        return Part(lambda scope: convert(run(scope)), kind)

    def _method(self, node: Node) -> Part:
        owner, name = unwrap(_tree(node.children[0])), _word(node.children[1])
        arguments = _expressions(node.children[2:])
        if owner.data == "ident" and owner.children[0] == "sql":
            return self._sql(name, arguments)
        if name == "size" and not arguments:
            return self._conversion(name, owner)
        if name in TEXT_CHECKS and len(arguments) == 1:
            return self._text_check(name, owner, arguments[0])
        if name in MACROS and len(arguments) == 2:
            return self._macro(name, owner, unwrap(arguments[0]), arguments[1])
        refuse(RuleProblemCode.UNKNOWN_FUNCTION, name)

    def _sql(self, name: Token, arguments: list[Node]) -> Part:
        if name not in SQL_FUNCTIONS or len(arguments) != 1:
            refuse(RuleProblemCode.UNKNOWN_FUNCTION, name)
        ask, kind = SQL_FUNCTIONS[name]
        run = self._build(arguments[0]).run
        return Part(lambda scope: ask(scope.sql, run(scope)), kind, SQL_POSSIBLE_VALUES.get(name))

    def _text_check(self, name: Token, owner: Node, argument: Node) -> Part:
        check = TEXT_CHECKS[name]
        whole, piece = self._build(owner).run, self._build(argument).run
        return Part(lambda scope: check(whole(scope), piece(scope), scope.limit), bool)

    def _macro(self, name: Token, group: Node, variable: Node, body: Node) -> Part:
        if self._has_macro:
            refuse(RuleProblemCode.TOO_COMPLEX, name)
        self._has_macro = True
        items = self._build(group)
        if variable.data != "ident" or variable.children[0] in NOT_A_VARIABLE:
            refuse(RuleProblemCode.SYNTAX, variable)
        self._variable = str(variable.children[0])
        self._variable_can_be = items.can_be
        run = self._build(body).run if name == "map" else self.build_boolean(body)
        # Outside its macro the variable is an unknown name again.
        self._variable = None
        return _macro_part(name, items.run, run)


def _macro_part(name: str, items: Run, run: Run) -> Part:
    match name:
        case "all":
            return Part(lambda scope: _decide(_truths(items, run, scope), False), bool)
        case "exists":
            return Part(lambda scope: _decide(_truths(items, run, scope), True), bool)
        case "exists_one":
            return Part(lambda scope: len(_chosen(items, run, scope)) == 1, bool)
        case "filter":
            return Part(lambda scope: _chosen(items, run, scope), list)
        case _:
            return Part(lambda scope: [run(scope) for _ in _each_item(items, scope)], list)


def _each_item(items: Run, scope: Scope) -> Iterator[JsonValue]:
    """Puts one item after the other into the scope, where the macro's body reads it."""
    group = items(scope)
    if not isinstance(group, (list, dict)) or len(group) > MAX_MACRO_ITEMS:
        raise EvaluationFailed
    for item in group:
        scope.item = item
        yield item


def _truths(items: Run, run: Run, scope: Scope) -> Iterator[bool | None]:
    return (_truth(run, scope) for _ in _each_item(items, scope))


def _chosen(items: Run, run: Run, scope: Scope) -> list[JsonValue]:
    return [item for item in _each_item(items, scope) if values.boolean(run(scope))]


def _decide(truths: Iterable[bool | None], decisive: bool) -> bool:
    """One decisive answer wins over failures: false for "and", true for "or"."""
    has_failed = False
    for truth in truths:
        if truth is decisive:
            return decisive
        if truth is None:
            has_failed = True
    if has_failed:
        raise EvaluationFailed
    return not decisive


def _truth(run: Run, scope: Scope) -> bool | None:
    try:
        return values.boolean(run(scope))
    except EvaluationFailed:
        return None


def _field(root: str, name: Token) -> Part:
    kind = FIELDS[root].get(name)
    if kind is None:
        refuse(RuleProblemCode.UNKNOWN_FIELD, name)
    key = str(name)
    return Part(lambda scope: scope.facts[root][key], kind, POSSIBLE_VALUES.get((root, key)))


def _literal(literal: Token) -> Part:
    value: JsonValue = None
    match literal.type:
        case "NULL_LIT":
            return Part(lambda _: None, type(None))
        case "BOOL_LIT":
            value = literal == "true"
        case "INT_LIT":
            value = values.read_integer_literal(literal)
        case "FLOAT_LIT":
            value = values.read_decimal_literal(literal)
        case "STRING_LIT":
            value = values.read_string_literal(literal)
    if value is None:
        refuse(RuleProblemCode.SYNTAX, literal)
    texts = ((value, literal),) if isinstance(value, str) else ()
    return Part(lambda _: value, type(value), texts=texts)


def _operands(node: Node) -> list[Node]:
    """All parts of a && b && c, which the parser nests as (a && b) && c."""
    operation = node.data
    operands = []
    while node.data == operation:
        operands.append(_tree(node.children[1]))
        node = unwrap(_tree(node.children[0]))
    return [node, *reversed(operands)]


def _expressions(lists: list[Node | Token]) -> list[Node]:
    return [_tree(item) for expressions in lists for item in _tree(expressions).children]


def _first_word(node: Node) -> Token | None:
    waiting: list[Node | Token] = [node]
    while waiting:
        first = waiting.pop()
        if isinstance(first, Token):
            return first
        waiting.extend(reversed(first.children))
    return None


def _tree(node: Node | Token) -> Node:
    if isinstance(node, Token):
        refuse(RuleProblemCode.SYNTAX, node)
    return node


def _word(node: Node | Token) -> Token:
    if isinstance(node, Token):
        return node
    refuse(RuleProblemCode.SYNTAX, node)
