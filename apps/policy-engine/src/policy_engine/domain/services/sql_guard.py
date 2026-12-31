import re
from collections.abc import Iterator
from dataclasses import dataclass, replace
from itertools import pairwise

from sqlglot import Token, TokenType, exp
from sqlglot.dialects.dialect import Dialect
from sqlglot.errors import ParseError

from policy_engine.domain.enums.sql_statement import SqlStatement
from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.value_objects.masked_text import MaskedText

# The config does not say which database is behind a tool, so both must agree.
POSTGRES = Dialect.get_or_raise("postgres")
MYSQL = Dialect.get_or_raise("mysql")
MAX_CHARACTERS = 10_000
MAX_TOKENS = 500
MAX_NESTED_BRACKETS = 50
MAX_TEXTS_PER_CALL = 4

# Security: the databases and the parser disagree on what these mean. See the spec §4.7.
UNREADABLE = re.compile(
    r"/\*[Mm]?!|/\*/|/\*(?:(?!\*/)[\s\S])*?/\*"
    r"|\r(?!\n)|[^\S \t\r\n]|[\x00-\x08\x0e-\x1f\x7f-\x9f]"
)

STATEMENTS: dict[type[exp.Expr], SqlStatement] = {
    exp.Drop: SqlStatement.DROP,
    exp.TruncateTable: SqlStatement.TRUNCATE,
    exp.Alter: SqlStatement.ALTER,
    exp.Delete: SqlStatement.DELETE,
    exp.Update: SqlStatement.UPDATE,
    exp.Merge: SqlStatement.MERGE,
    exp.Insert: SqlStatement.INSERT,
    exp.Create: SqlStatement.CREATE,
}
OPENING_BRACKETS = frozenset({TokenType.L_PAREN, TokenType.L_BRACKET, TokenType.L_BRACE})
CLOSING_BRACKETS = frozenset({TokenType.R_PAREN, TokenType.R_BRACKET, TokenType.R_BRACE})
STATEMENT_WORDS = frozenset(
    {
        TokenType.SEMICOLON,
        TokenType.SELECT,
        TokenType.DELETE,
        TokenType.UPDATE,
        TokenType.INSERT,
        TokenType.MERGE,
        TokenType.DROP,
        TokenType.TRUNCATE,
        TokenType.ALTER,
        TokenType.CREATE,
        TokenType.WHERE,
        TokenType.OR,
        TokenType.INTO,
    }
)
# In MySQL || is an OR and "a" is a text, so a WHERE with them can be true for every row.
OTHER_MEANING_IN_MYSQL = frozenset({TokenType.DPIPE, TokenType.IDENTIFIER})


@dataclass(frozen=True)
class SqlFacts:
    statement: SqlStatement
    # True only when every DELETE and UPDATE, or the outer SELECT, limits its rows by a column.
    has_where: bool
    # Lower case, as written and without the parts before: "public.users" and "users".
    tables: tuple[str, ...]


class SqlGuard:
    """Reads the SQL texts of one call. Each text is parsed once, however many rules ask."""

    def __init__(self) -> None:
        self._facts: dict[str, SqlFacts | None] = {}

    def read(self, value: object) -> SqlFacts:
        # Security: masking can move a comment, so only the original text says what will run.
        if not isinstance(value, MaskedText):
            raise EvaluationFailed
        text = value.original
        if text not in self._facts:
            if len(self._facts) == MAX_TEXTS_PER_CALL:
                raise EvaluationFailed
            self._facts[text] = _facts_or_none(text)
        facts = self._facts[text]
        if facts is None:
            raise EvaluationFailed
        return facts


def read_sql(text: str) -> SqlFacts:
    """Raises EvaluationFailed for every text it cannot read with certainty."""
    try:
        facts = _strictest(text)
    except Exception:
        # Security: raised below, because the parser's error quotes the SQL.
        facts = None
    if facts is None:
        raise EvaluationFailed
    return facts


def _facts_or_none(text: str) -> SqlFacts | None:
    try:
        return read_sql(text)
    except EvaluationFailed:
        return None


def _strictest(text: str) -> SqlFacts:
    if len(text) > MAX_CHARACTERS or UNREADABLE.search(text):
        raise EvaluationFailed
    postgres_tokens, mysql_tokens = POSTGRES.tokenize(text), MYSQL.tokenize(text)
    if _is_too_complex(postgres_tokens) or _is_too_complex(mysql_tokens):
        raise EvaluationFailed
    # Security: the parser takes ONLY (users) for a function, so the table would be missed.
    if _has_only_with_brackets(postgres_tokens) or _has_only_with_brackets(mysql_tokens):
        raise EvaluationFailed
    postgres = _read_statement(POSTGRES, postgres_tokens, text)
    mysql = _read_statement(MYSQL, mysql_tokens, text)
    if postgres and mysql:
        # Security: either name alone would get past a rule that looks for the other one.
        if postgres.statement is not mysql.statement:
            raise EvaluationFailed
        return SqlFacts(
            statement=postgres.statement,
            has_where=postgres.has_where and mysql.has_where,
            tables=tuple(sorted({*postgres.tables, *mysql.tables})),
        )
    # Security: what one dialect reads as a comment can be a statement in the unread one.
    if _statement_words(postgres_tokens) != _statement_words(mysql_tokens):
        raise EvaluationFailed
    if mysql:
        return mysql
    if postgres:
        is_unclear = any(token.token_type in OTHER_MEANING_IN_MYSQL for token in postgres_tokens)
        return replace(postgres, has_where=postgres.has_where and not is_unclear)
    raise EvaluationFailed


def _is_too_complex(tokens: list[Token]) -> bool:
    depth = deepest = 0
    for token in tokens:
        if token.token_type in OPENING_BRACKETS:
            depth += 1
            deepest = max(deepest, depth)
        elif token.token_type in CLOSING_BRACKETS:
            depth -= 1
    return len(tokens) > MAX_TOKENS or deepest > MAX_NESTED_BRACKETS


def _has_only_with_brackets(tokens: list[Token]) -> bool:
    return any(
        word.text.upper() == "ONLY" and after.token_type is TokenType.L_PAREN
        for word, after in pairwise(tokens)
    )


def _statement_words(tokens: list[Token]) -> list[TokenType]:
    return [token.token_type for token in tokens if token.token_type in STATEMENT_WORDS]


def _read_statement(dialect: Dialect, tokens: list[Token], text: str) -> SqlFacts | None:
    """None when this dialect cannot parse the text."""
    try:
        parsed = dialect.parser().parse(tokens, text)
    except ParseError:
        return None
    # An empty statement and the comment after a last semicolon are not statements.
    trees = [tree for tree in parsed if tree is not None and not isinstance(tree, exp.Semicolon)]
    if len(trees) != 1:
        raise EvaluationFailed
    tree = trees[0]
    if not isinstance(tree, (exp.Query, *STATEMENTS)):
        raise EvaluationFailed
    writes = list(_writes(tree))
    kinds = {STATEMENTS[type(write)] for write in writes}
    if len(kinds) > 1 or tree.find(exp.Command, exp.Into) or _deletes_in_a_merge(tree):
        raise EvaluationFailed
    return SqlFacts(
        statement=kinds.pop() if kinds else SqlStatement.SELECT,
        has_where=_has_where(tree, writes),
        tables=tuple(
            sorted({name for table in tree.find_all(exp.Table) for name in _names(table)})
        ),
    )


def _writes(tree: exp.Expr) -> Iterator[exp.Expr]:
    # The parts of an ALTER or a MERGE, such as DROP COLUMN, are not statements of their own.
    for node in tree.walk():
        if type(node) in STATEMENTS and not node.find_ancestor(exp.Alter, exp.Whens):
            yield node


# Security: a DELETE under the name of a MERGE would get past a rule about deletes.
def _deletes_in_a_merge(tree: exp.Expr) -> bool:
    return any(when.args["then"].name.upper() == "DELETE" for when in tree.find_all(exp.When))


def _has_where(tree: exp.Expr, writes: list[exp.Expr]) -> bool:
    if not writes:
        return _query_has_where(tree)
    return all(
        isinstance(write, (exp.Delete, exp.Update)) and _limits_rows(write) for write in writes
    )


def _query_has_where(query: exp.Expr) -> bool:
    match query:
        case exp.Subquery():
            return _query_has_where(query.this)
        case exp.SetOperation():
            return _query_has_where(query.left) and _query_has_where(query.right)
        case _:
            return _limits_rows(query)


def _limits_rows(statement: exp.Expr) -> bool:
    where = statement.args.get("where")
    return where is not None and _names_a_column(where.this, is_negated=False)


# "id = 1 OR 1=1" is true for every row, so for an OR both sides must name a column.
def _names_a_column(condition: exp.Expr, *, is_negated: bool) -> bool:
    match condition:
        case exp.Paren():
            return _names_a_column(condition.this, is_negated=is_negated)
        case exp.Not():
            return _names_a_column(condition.this, is_negated=not is_negated)
        case exp.Or() | exp.And():
            sides = (_names_a_column(side, is_negated=is_negated) for side in condition.flatten())
            # NOT (a AND b) means NOT a OR NOT b.
            return all(sides) if isinstance(condition, exp.Or) != is_negated else any(sides)
        case _:
            return condition.find(exp.Column) is not None


def _names(table: exp.Table) -> Iterator[str]:
    function = table.this
    last = function.name or function.sql_name() if isinstance(function, exp.Func) else table.name
    parts = [part.lower() for part in (table.catalog, table.db, last) if part]
    for index in range(len(parts)):
        yield ".".join(parts[index:])
