from dataclasses import dataclass, field
from itertools import islice
from typing import Self

from celpy import Environment
from celpy.celparser import CELParseError, CELParser
from lark import Tree
from lark.exceptions import UnexpectedInput

from policy_engine.domain.enums.rule_problem import RuleProblemCode
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.errors.rule_refused import RuleRefused
from policy_engine.domain.services.cel_evaluator import (
    WRAPPERS,
    Node,
    Run,
    Scope,
    build_rule,
    refuse,
)
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.value_objects.json_document import JsonValue

MAX_BYTES = 4_096
MAX_TOKENS = 600
MAX_NODES = 300
MAX_NESTING = 20
CHAINS = frozenset({"conditionaland", "conditionalor"})
# They only hold parts of the node above them, which is counted.
NOT_COUNTED = frozenset({"exprlist", "unary_not", "unary_neg"})

PARSER = Environment()


@dataclass(frozen=True)
class CelRule:
    """The checked condition of one rule, ready to run on any number of calls."""

    _run: Run = field(repr=False)
    reads_arguments: bool
    # Line and column of a text that a field with fixed values never holds, if there is one.
    impossible_value: tuple[int, int] | None

    @classmethod
    def build(cls, expression: str) -> Self:
        """Raises RuleRefused when the rule may not run."""
        if len(expression.encode("utf-8", "surrogatepass")) > MAX_BYTES:
            raise RuleRefused(RuleProblemCode.TOO_COMPLEX, 1, 1)
        _check_tokens(expression)
        tree = _parse(expression)
        # Security: first, because building is recursive and a deep tree would break it.
        _check_size(tree)
        reads_arguments = any(name.children[0] == "args" for name in tree.find_data("ident"))
        built = build_rule(tree)
        return cls(built.run, reads_arguments, built.impossible_value)

    def is_match(self, facts: CallFacts, sql: SqlGuard) -> bool:
        """Raises EvaluationFailed when the rule has no sure answer for this call."""
        result: JsonValue = None
        try:
            result = self._run(Scope(facts, sql))
        except Exception:
            # Security: raised below, because the caught error could hold an argument.
            result = None
        if isinstance(result, bool):
            return result
        raise EvaluationFailed


def _check_tokens(expression: str) -> None:
    """Parsing takes 0.05 ms per token and cannot be stopped, but counting them is fast."""
    lexer = CELParser.CEL_PARSER
    if lexer is None:
        raise RuntimeError("the CEL parser is not set up")
    try:
        extra = next(islice(lexer.lex(expression), MAX_TOKENS, None), None)
    except UnexpectedInput:
        # The parser stops at the same place and says where it is.
        return
    if extra:
        raise RuleRefused(RuleProblemCode.TOO_COMPLEX, extra.line or 1, extra.column or 1)


def _parse(expression: str) -> Node:
    try:
        return PARSER.compile(expression)
    except CELParseError as error:
        # Security: raised below, because the parser's error quotes the rule.
        line, column = error.line or 1, error.column or 1
    raise RuleRefused(RuleProblemCode.SYNTAX, line, column)


def _check_size(tree: Node) -> None:
    nodes = 0
    # Each node with its depth, and the kind of chain it continues.
    waiting: list[tuple[Node, int, str | None]] = [(tree, 0, None)]
    while waiting:
        node, depth, chain = waiting.pop()
        is_wrapper = node.data in WRAPPERS and len(node.children) == 1
        # a && b && c is one level, although the parser nests it as (a && b) && c.
        if not (is_wrapper or node.data == chain or _is_not_counted(node)):
            nodes += 1
            depth += 1
        if nodes > MAX_NODES or depth > MAX_NESTING:
            refuse(RuleProblemCode.TOO_COMPLEX, node)
        for index, child in enumerate(node.children):
            if isinstance(child, Tree):
                waiting.append((child, depth, chain if is_wrapper else _chain(node, index)))


def _chain(node: Node, index: int) -> str | None:
    return node.data if node.data in CHAINS and index == 0 else None


def _is_not_counted(node: Node) -> bool:
    return node.data in NOT_COUNTED or node.data.startswith("relation_")
