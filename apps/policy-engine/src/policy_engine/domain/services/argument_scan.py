import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass

from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.services.pii import is_aadhaar_number, is_card_number
from policy_engine.domain.services.text_scan import (
    BLANK,
    KINDS_BY_SENSITIVITY,
    find_spans,
    texts_with_findings,
    to_utf16,
)
from policy_engine.domain.value_objects.detection import Detection, Span
from policy_engine.domain.value_objects.json_document import JsonValue

MAX_DETECTIONS = 250
# Security: many values below one long key would repeat that key in every pointer.
MAX_POINTER_CHARACTERS = 1_000_000
PLACEHOLDER = re.compile(
    rf"\[({'|'.join(kind.name for kind in KINDS_BY_SENSITIVITY)})_[0-9]{{1,9}}\]"
)

# The way to a value: its parent's path and its own key or index. The top is None.
type Path = tuple[Path | None, str | int] | None


@dataclass(frozen=True)
class ArgumentFindings:
    detections: tuple[Detection, ...]
    # Also the kinds of the placeholders that the agent sent back.
    kinds: frozenset[DetectionKind]


def scan_arguments(
    root: dict[str, JsonValue], check_time: Callable[[], object]
) -> ArgumentFindings:
    """Where the arguments hold personal data and credentials."""
    scanner = _Scanner(root, check_time)
    scanner.scan(root, None)
    kinds = scanner.sent_kinds | {detection.kind for detection in scanner.detections}
    return ArgumentFindings(tuple(scanner.detections), frozenset(kinds))


class _Scanner:
    def __init__(self, root: dict[str, JsonValue], check_time: Callable[[], object]) -> None:
        self.detections: list[Detection] = []
        self._check_time = check_time
        self._pointer_characters = 0
        texts = list(_texts(root))
        self._texts_with_findings = texts_with_findings(texts)
        self.sent_kinds = {
            DetectionKind[match[1]] for match in PLACEHOLDER.finditer(BLANK.join(texts))
        }

    def scan(self, value: JsonValue, path: Path) -> None:
        match value:
            case str():
                self._scan_text(value, path, DetectionTarget.STRING)
            case bool() | None:
                return
            case int() | float():
                self._scan_number(value, path)
            case list():
                for index, item in enumerate(value):
                    self.scan(item, (path, index))
            case dict():
                for key, member in value.items():
                    self._scan_text(key, (path, key), DetectionTarget.OBJECT_KEY)
                    self.scan(member, (path, key))

    def _scan_text(self, text: str, path: Path, target: DetectionTarget) -> None:
        if text in self._texts_with_findings:
            self._add(to_utf16(text, find_spans(text, self._check_time)), path, target)

    def _scan_number(self, number: int | float, path: Path) -> None:
        if number != int(number):
            return
        digits = str(abs(int(number)))
        if is_card_number(digits):
            self._add([Span(DetectionKind.CARD, 0, 0)], path, DetectionTarget.NUMBER)
        elif is_aadhaar_number(digits):
            self._add([Span(DetectionKind.IN_AADHAAR, 0, 0)], path, DetectionTarget.NUMBER)

    def _add(self, spans: list[Span], path: Path, target: DetectionTarget) -> None:
        pointer = _pointer(path)
        self._pointer_characters += len(pointer) * len(spans)
        # Security: a cut list would say "nothing more found", so too many is an error.
        if (
            len(self.detections) + len(spans) > MAX_DETECTIONS
            or self._pointer_characters > MAX_POINTER_CHARACTERS
        ):
            raise PolicyEngineErrors.payload_too_large()
        self.detections += [
            Detection(kind, pointer, target, start, end) for kind, start, end in spans
        ]


def _texts(value: JsonValue) -> Iterator[str]:
    match value:
        case str():
            yield value
        case list():
            for item in value:
                yield from _texts(item)
        case dict():
            for key, member in value.items():
                yield key
                yield from _texts(member)


def _pointer(path: Path) -> str:
    tokens = []
    while path is not None:
        path, token = path
        tokens.append(str(token).replace("~", "~0").replace("/", "~1"))
    return "".join(f"/{token}" for token in reversed(tokens))
