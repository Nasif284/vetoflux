from collections.abc import Iterator
from typing import NamedTuple

from policy_engine.domain.enums.detection_kind import DetectionTarget
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.value_objects.json_document import JsonValue

# Security: many values below one long key would repeat that key in every pointer.
MAX_POINTER_CHARACTERS = 1_000_000

# The way to a value: its parent's path and its own key or index. The top is None.
type Path = tuple[Path | None, str | int] | None


class Place(NamedTuple):
    path: Path
    target: DetectionTarget
    value: str | int | float


class Pointers:
    """The JSON pointers of one answer. It counts them, because an answer has a limit."""

    def __init__(self, max_findings: int) -> None:
        self._findings_left = max_findings
        self._characters_left = MAX_POINTER_CHARACTERS

    def to(self, path: Path, findings: int) -> str:
        pointer = _pointer(path)
        self._findings_left -= findings
        self._characters_left -= len(pointer) * findings
        # Security: a cut list would say "nothing more found", so too many is an error.
        if self._findings_left < 0 or self._characters_left < 0:
            raise PolicyEngineErrors.payload_too_large()
        return pointer


def places_in(root: dict[str, JsonValue]) -> Iterator[Place]:
    """Every key, text and number, in the order of the document."""
    return _places(root, None)


def _places(value: JsonValue, path: Path) -> Iterator[Place]:
    match value:
        case str():
            yield Place(path, DetectionTarget.STRING, value)
        case bool() | None:
            return
        case int() | float():
            yield Place(path, DetectionTarget.NUMBER, value)
        case list():
            for index, item in enumerate(value):
                yield from _places(item, (path, index))
        case dict():
            for key, member in value.items():
                yield Place((path, key), DetectionTarget.OBJECT_KEY, key)
                yield from _places(member, (path, key))


def _pointer(path: Path) -> str:
    tokens = []
    while path is not None:
        path, token = path
        tokens.append(str(token).replace("~", "~0").replace("/", "~1"))
    return "".join(f"/{token}" for token in reversed(tokens))
