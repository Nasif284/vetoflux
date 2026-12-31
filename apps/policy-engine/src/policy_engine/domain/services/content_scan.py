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

MAX_CONTENT_DETECTIONS = 500


def scan_json(
    root: dict[str, JsonValue], check_time: Callable[[], object]
) -> tuple[Detection, ...]:
    """Every place in a document that holds personal data, a credential or an instruction."""
    places = list(places_in(root))
    texts = [place.value for place in places if isinstance(place.value, str)]
    with_values = texts_with_findings(texts)
    with_phrases = texts_with(texts, find_injection_phrases)
    pointers = Pointers(MAX_CONTENT_DETECTIONS)
    detections: list[Detection] = []
    for path, target, value in places:
        if isinstance(value, str):
            # Most texts have neither, and a search of its own for each would take most of the time.
            values = find_spans(value, check_time) if value in with_values else []
            phrases = find_injection_phrases(value) if value in with_phrases else []
            spans = _in_order(value, values, phrases) if values or phrases else []
        else:
            kind = find_in_number(value)
            spans = [Span(kind, 0, 0)] if kind else []
        if spans:
            detections += _detections(spans, path, target, pointers)
    return tuple(detections)


def scan_text(text: str, check_time: Callable[[], object]) -> tuple[Detection, ...]:
    """The same for a plain text, which has no pointers."""
    pointers = Pointers(MAX_CONTENT_DETECTIONS)
    spans = _in_order(text, find_spans(text, check_time), find_injection_phrases(text))
    return tuple(_detections(spans, None, DetectionTarget.STRING, pointers))


def _in_order(text: str, values: list[Span], phrases: list[Span]) -> list[Span]:
    # A phrase is a signal, not something to mask, so it stays apart and may overlap a value.
    spans = [*to_utf16(text, values), *to_utf16(text, phrases)]
    return sorted(spans, key=lambda span: span.start)


def _detections(
    spans: list[Span], path: Path, target: DetectionTarget, pointers: Pointers
) -> list[Detection]:
    pointer = pointers.to(path, len(spans))
    return [Detection(kind, pointer, target, start, end) for kind, start, end in spans]
