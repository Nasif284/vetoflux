from collections.abc import Callable

from policy_engine.domain.enums.detection_kind import DetectionTarget
from policy_engine.domain.services.injection_signals import find_injection_phrases
from policy_engine.domain.services.json_places import Path, Pointers, places_in
from policy_engine.domain.services.pii import find_in_number
from policy_engine.domain.services.text_scan import (
    find_spans,
    texts_with,
    texts_with_findings,
    to_utf16,
)
from policy_engine.domain.value_objects.detection import Detection, Span
from policy_engine.domain.value_objects.json_document import JsonValue

MAX_CONTENT_DETECTIONS = 1_000


def scan_json(
    root: dict[str, JsonValue], check_time: Callable[[], object]
) -> tuple[Detection, ...]:
    """Every place in a document that holds personal data, a credential or an instruction."""
    places = list(places_in(root))
    texts = [place.value for place in places if isinstance(place.value, str)]
    texts_to_scan = texts_with_findings(texts) | texts_with(texts, find_injection_phrases)
    pointers = Pointers(MAX_CONTENT_DETECTIONS)
    detections: list[Detection] = []
    for path, target, value in places:
        if not isinstance(value, str):
            kind = find_in_number(value)
            spans = [Span(kind, 0, 0)] if kind else []
        elif value in texts_to_scan:
            spans = _spans_in(value, check_time)
        else:
            continue
        detections += _detections(spans, path, target, pointers)
    return tuple(detections)


def scan_text(text: str, check_time: Callable[[], object]) -> tuple[Detection, ...]:
    """The same for a plain text, which has no pointers."""
    pointers = Pointers(MAX_CONTENT_DETECTIONS)
    spans = _spans_in(text, check_time)
    return tuple(_detections(spans, None, DetectionTarget.STRING, pointers))


def _spans_in(text: str, check_time: Callable[[], object]) -> list[Span]:
    # A phrase is a signal, not something to mask, so it stays apart and may overlap the others.
    spans = [
        *to_utf16(text, find_spans(text, check_time)),
        *to_utf16(text, find_injection_phrases(text)),
    ]
    return sorted(spans, key=lambda span: span.start)


def _detections(
    spans: list[Span], path: Path, target: DetectionTarget, pointers: Pointers
) -> list[Detection]:
    if not spans:
        return []
    pointer = pointers.to(path, len(spans))
    return [Detection(kind, pointer, target, start, end) for kind, start, end in spans]
