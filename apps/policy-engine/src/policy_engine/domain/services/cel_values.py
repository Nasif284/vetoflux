"""How rules read and compare values. Python alone would say that true == 1 and "1_0" is 10."""

import math
import re

from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.work_limit import WorkLimit
from policy_engine.domain.value_objects.json_document import JsonValue

SMALLEST_INTEGER = -(2**63)
LARGEST_INTEGER = 2**63 - 1
WHOLE_NUMBER = re.compile(r"-?[0-9]{1,19}")
DECIMAL_NUMBER = re.compile(r"-?[0-9]{1,400}(?:\.[0-9]{1,400})?(?:[eE][+-]?[0-9]{1,3})?")

ESCAPE = re.compile(
    r"""\\(?: (?P<sign>[abfnrtv\\?"'`]) | (?P<octal>[0-3][0-7]{2})
    | x(?P<hex2>[0-9a-fA-F]{2}) | u(?P<hex4>[0-9a-fA-F]{4}) | U(?P<hex8>[0-9a-fA-F]{8}) )""",
    re.VERBOSE,
)
SIGNS = {"a": "\a", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v"}


def number(value: JsonValue) -> int | float:
    # Security: in Python a bool is an int, so `true` would pass as 1.
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    raise EvaluationFailed


def text(value: JsonValue) -> str:
    if isinstance(value, str):
        return value
    raise EvaluationFailed


def boolean(value: JsonValue) -> bool:
    if isinstance(value, bool):
        return value
    raise EvaluationFailed


def are_equal(left: JsonValue, right: JsonValue, limit: WorkLimit) -> bool:
    """Values of different types fail: "5" is not 5, but a plain "no" could skip a block."""
    limit.spend(1)
    if left is None or right is None:
        return left is right
    if isinstance(left, bool) and isinstance(right, bool):
        return left is right
    if isinstance(left, str) and isinstance(right, str):
        limit.spend_on_text(left)
        return left == right
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(
            are_equal(one, other, limit) for one, other in zip(left, right, strict=True)
        )
    if isinstance(left, dict) and isinstance(right, dict):
        limit.spend(len(left))
        return left.keys() == right.keys() and all(
            are_equal(value, right[key], limit) for key, value in left.items()
        )
    return number(left) == number(right)


def is_less(left: JsonValue, right: JsonValue, limit: WorkLimit) -> bool:
    if isinstance(left, str) and isinstance(right, str):
        limit.spend_on_text(left)
        return left < right
    return number(left) < number(right)


def is_in(value: JsonValue, group: JsonValue, limit: WorkLimit) -> bool:
    if isinstance(group, dict):
        return text(value) in group
    if not isinstance(group, list):
        raise EvaluationFailed
    has_failed = False
    for item in group:
        try:
            if are_equal(value, item, limit):
                return True
        except EvaluationFailed:
            has_failed = True
    if has_failed:
        raise EvaluationFailed
    return False


def starts_with(whole: JsonValue, piece: JsonValue, limit: WorkLimit) -> bool:
    limit.spend_on_text(text(piece))
    return text(whole).startswith(text(piece))


def ends_with(whole: JsonValue, piece: JsonValue, limit: WorkLimit) -> bool:
    limit.spend_on_text(text(piece))
    return text(whole).endswith(text(piece))


def contains(whole: JsonValue, piece: JsonValue, limit: WorkLimit) -> bool:
    limit.spend_on_search(text(whole), text(piece))
    return text(piece) in text(whole)


def member(value: JsonValue, name: str) -> JsonValue:
    if isinstance(value, dict) and name in value:
        return value[name]
    raise EvaluationFailed


def has_member(value: JsonValue, name: str) -> bool:
    if isinstance(value, dict):
        return name in value
    raise EvaluationFailed


def item_at(value: JsonValue, index: JsonValue) -> JsonValue:
    if isinstance(value, dict):
        return member(value, text(index))
    if (
        isinstance(value, list)
        and isinstance(index, int)
        and not isinstance(index, bool)
        # Python would read [-1] as the last item.
        and 0 <= index < len(value)
    ):
        return value[index]
    raise EvaluationFailed


def size(value: JsonValue) -> int:
    if isinstance(value, (str, list, dict)):
        return len(value)
    raise EvaluationFailed


def to_int(value: JsonValue) -> int:
    # Python's int() also reads " 5", "1_0" and digits of other scripts.
    if isinstance(value, str) and not WHOLE_NUMBER.fullmatch(value):
        raise EvaluationFailed
    whole = int(value if isinstance(value, str) else number(value))
    if not SMALLEST_INTEGER <= whole <= LARGEST_INTEGER:
        raise EvaluationFailed
    return whole


def to_double(value: JsonValue) -> float:
    if isinstance(value, str) and not DECIMAL_NUMBER.fullmatch(value):
        raise EvaluationFailed
    double = float(value if isinstance(value, str) else number(value))
    if not math.isfinite(double):
        raise EvaluationFailed
    return double


def to_string(value: JsonValue) -> str:
    match value:
        case str():
            return value
        case bool():
            return "true" if value else "false"
        case int():
            return str(value)
        case _:
            # Languages write decimals differently, so a rule could compare with the wrong text.
            raise EvaluationFailed


# The three below give None for what the parser lets through but CEL does not allow.
def read_integer_literal(literal: str) -> int | None:
    whole = int(literal, 16 if "0x" in literal else 10)
    return whole if SMALLEST_INTEGER <= whole <= LARGEST_INTEGER else None


def read_decimal_literal(literal: str) -> float | None:
    double = float(literal)
    return double if math.isfinite(double) else None


def read_string_literal(literal: str) -> str | None:
    is_raw = literal[0] in "rR"
    quote = literal[-1]
    content = literal[2 if is_raw else 1 : -1]
    if is_raw:
        return None if quote in content or "\r" in content else content
    without_escapes = ESCAPE.sub("", content)
    if any(character in without_escapes for character in ("\\", quote, "\r")):
        return None
    try:
        decoded = ESCAPE.sub(_character, content)
        decoded.encode("utf-8")
    except ValueError:
        # A code point that does not exist, or half of a surrogate pair.
        return None
    return decoded


def _character(match: re.Match[str]) -> str:
    if match["sign"]:
        return SIGNS.get(match["sign"], match["sign"])
    if match["octal"]:
        return chr(int(match["octal"], 8))
    return chr(int(match["hex2"] or match["hex4"] or match["hex8"], 16))
