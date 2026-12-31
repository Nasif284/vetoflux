import re
from collections.abc import Callable
from dataclasses import dataclass

from policy_engine.domain.enums.detection_kind import DetectionKind
from policy_engine.domain.services.json_places import Pointers, places_in
from policy_engine.domain.services.pii import find_in_number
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
PLACEHOLDER = re.compile(
    rf"\[({'|'.join(kind.name for kind in KINDS_BY_SENSITIVITY)})_[0-9]{{1,9}}\]"
)


@dataclass(frozen=True)
class ArgumentFindings:
    detections: tuple[Detection, ...]
    # Also the kinds of the placeholders that the agent sent back.
    kinds: frozenset[DetectionKind]


def scan_arguments(
    root: dict[str, JsonValue], check_time: Callable[[], object]
) -> ArgumentFindings:
    """Where the arguments hold personal data and credentials."""
    places = list(places_in(root))
    texts = [place.value for place in places if isinstance(place.value, str)]
    with_findings = texts_with_findings(texts)
    pointers = Pointers(MAX_DETECTIONS)
    detections: list[Detection] = []
    for path, target, value in places:
        if isinstance(value, str):
            is_worth_a_search = value in with_findings
            spans = to_utf16(value, find_spans(value, check_time)) if is_worth_a_search else []
        else:
            kind = find_in_number(value)
            spans = [Span(kind, 0, 0)] if kind else []
        if spans:
            pointer = pointers.to(path, len(spans))
            detections += [Detection(kind, pointer, target, *place) for kind, *place in spans]
    sent_kinds = {DetectionKind[match[1]] for match in PLACEHOLDER.finditer(BLANK.join(texts))}
    kinds = sent_kinds | {detection.kind for detection in detections}
    return ArgumentFindings(tuple(detections), frozenset(kinds))
