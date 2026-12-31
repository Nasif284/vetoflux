import json
import math
import re
from dataclasses import dataclass, field
from typing import NoReturn

from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors

type JsonValue = bool | int | float | str | list[JsonValue] | dict[str, JsonValue] | None

MAX_SAFE_INTEGER = 2**53 - 1
MAX_SAFE_INTEGER_LENGTH = len(str(-MAX_SAFE_INTEGER))

# Security: possessive repeats never step back, so hostile text costs linear time.
NEXT_BRACKET_OR_COMMA = re.compile(
    r"""(?: [^"{}\[\],]++ | "(?:[^"\\]|\\.)*+"? )*+ ([{}\[\],]?)""", re.VERBOSE | re.DOTALL
)


@dataclass(frozen=True)
class JsonLimits:
    max_bytes: int
    max_values: int
    max_depth: int


# S1 counts values and depth the same way (packages/mcp-transport/src/strict-json.ts).
ARGUMENT_LIMITS = JsonLimits(max_bytes=256 * 1024, max_values=10_000, max_depth=100)


@dataclass(frozen=True)
class JsonDocument:
    """One JSON object from outside, read so that every other reader sees the same values."""

    # Security: left out of repr, so a log line or a traceback cannot show the arguments.
    root: dict[str, JsonValue] = field(repr=False)

    @classmethod
    def parse(cls, data: bytes, limits: JsonLimits) -> "JsonDocument":
        if len(data) > limits.max_bytes:
            raise PolicyEngineErrors.payload_too_large()
        root: JsonValue = None
        try:
            text = data.decode("utf-8")
            is_too_complex = _is_too_complex(text, limits)
            if not is_too_complex:
                root = _read(text)
        except ValueError:
            # Security: raised below, because the caught error holds the whole text.
            is_too_complex = False
        if is_too_complex:
            raise PolicyEngineErrors.payload_too_large()
        if not isinstance(root, dict):
            raise PolicyEngineErrors.validation_failed()
        return cls(root)


# Runs before json.loads, so its work and recursion are bounded. Reads any text, valid or not.
def _is_too_complex(text: str, limits: JsonLimits) -> bool:
    depth = 0
    values = 1
    for match in NEXT_BRACKET_OR_COMMA.finditer(text):
        match match[1]:
            case "{" | "[":
                depth += 1
                values += 1
            case "}" | "]":
                depth -= 1
            case ",":
                values += 1
        if depth > limits.max_depth or values > limits.max_values:
            return True
        if depth < 0:
            # json.loads refuses the text here at the latest, so it never reads the rest.
            return False
    return False


def _read(text: str) -> JsonValue:
    value: JsonValue = json.loads(
        text,
        object_pairs_hook=_object_without_duplicates,
        parse_int=_safe_integer,
        parse_float=_finite_number,
        parse_constant=_refuse_constant,
    )
    if "\\u" in text:
        # Only an escape can make a lone surrogate, and encoding fails on it, in keys too.
        json.dumps(value, ensure_ascii=False).encode("utf-8")
    return value


def _object_without_duplicates(members: list[tuple[str, JsonValue]]) -> dict[str, JsonValue]:
    result = dict(members)
    if len(result) != len(members):
        raise ValueError("duplicate key")
    return result


def _safe_integer(digits: str) -> int:
    # Security: JavaScript rounds larger integers, so S1 and S2 would judge different numbers.
    if len(digits) > MAX_SAFE_INTEGER_LENGTH or abs(int(digits)) > MAX_SAFE_INTEGER:
        raise ValueError("unsafe integer")
    return int(digits)


def _finite_number(digits: str) -> float:
    number = float(digits)
    if not math.isfinite(number):
        raise ValueError("infinite number")
    return number


def _refuse_constant(_name: str) -> NoReturn:
    raise ValueError("not a JSON number")
