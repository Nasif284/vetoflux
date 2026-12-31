import re
from collections.abc import Iterator
from dataclasses import dataclass, field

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
from policy_engine.domain.value_objects.masked_text import MaskedText

MAX_DETECTIONS = 1_000
# Security: many values below one long key would repeat that key in every pointer.
MAX_POINTER_CHARACTERS = 1_000_000
PLACEHOLDER = re.compile(
    rf"\[({'|'.join(kind.name for kind in KINDS_BY_SENSITIVITY)})_[0-9]{{1,9}}\]"
)

# The way to a value: its parent's path and its own key or index. The top is None.
type Path = tuple[Path | None, str | int] | None


@dataclass(frozen=True)
class MaskedArguments:
    # Security: keys are part of the arguments, so no repr shows them.
    root: dict[str, JsonValue] = field(repr=False)
    detections: tuple[Detection, ...]
    kinds: frozenset[DetectionKind]


def mask_arguments(root: dict[str, JsonValue]) -> MaskedArguments:
    """The copy that rules may read, with a placeholder such as [EMAIL_1] for each value."""
    masker = _Masker(root)
    masked = masker.mask_object(root, None)
    kinds = masker.sent_kinds | {detection.kind for detection in masker.detections}
    return MaskedArguments(masked, tuple(masker.detections), frozenset(kinds))


class _Masker:
    def __init__(self, root: dict[str, JsonValue]) -> None:
        self.detections: list[Detection] = []
        self.sent_kinds: set[DetectionKind] = set()
        self._sent_placeholders: set[str] = set()
        self._placeholders: dict[tuple[DetectionKind, str], str] = {}
        self._last_numbers = dict.fromkeys(DetectionKind, 0)
        self._pointer_characters = 0
        texts = list(_texts(root))
        self._texts_to_mask = texts_with_findings(texts)
        for match in PLACEHOLDER.finditer(BLANK.join(texts)):
            self._sent_placeholders.add(match[0])
            self.sent_kinds.add(DetectionKind[match[1]])

    def mask_object(self, members: dict[str, JsonValue], path: Path) -> dict[str, JsonValue]:
        masked: dict[str, JsonValue] = {}
        for key, value in members.items():
            member = (path, key)
            masked_key = self._mask_text(key, member, DetectionTarget.OBJECT_KEY)
            masked[masked_key] = self._mask(value, member)
        if len(masked) != len(members):
            raise PolicyEngineErrors.validation_failed()
        return masked

    def _mask(self, value: JsonValue, path: Path) -> JsonValue:
        match value:
            case str():
                return MaskedText(self._mask_text(value, path, DetectionTarget.STRING), value)
            case bool() | None:
                return value
            case int() | float():
                return self._mask_number(value, path)
            case list():
                return [self._mask(item, (path, index)) for index, item in enumerate(value)]
            case dict():
                return self.mask_object(value, path)

    def _mask_text(self, text: str, path: Path, target: DetectionTarget) -> str:
        if text not in self._texts_to_mask:
            return text
        spans = find_spans(text)
        self._add(to_utf16(text, spans), path, target)
        parts = []
        position = 0
        for kind, start, end in spans:
            parts += [text[position:start], self._placeholder(kind, text[start:end])]
            position = end
        return "".join([*parts, text[position:]])

    def _mask_number(self, number: int | float, path: Path) -> JsonValue:
        if number != int(number):
            return number
        digits = str(abs(int(number)))
        if is_card_number(digits):
            kind = DetectionKind.CARD
        elif is_aadhaar_number(digits):
            kind = DetectionKind.IN_AADHAAR
        else:
            return number
        self._add([Span(kind, 0, 0)], path, DetectionTarget.NUMBER)
        return MaskedText(self._placeholder(kind, digits), digits)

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

    def _placeholder(self, kind: DetectionKind, value: str) -> str:
        placeholder = self._placeholders.get((kind, value))
        while placeholder is None or placeholder in self._sent_placeholders:
            self._last_numbers[kind] += 1
            placeholder = f"[{kind.name}_{self._last_numbers[kind]}]"
        self._placeholders[kind, value] = placeholder
        return placeholder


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
