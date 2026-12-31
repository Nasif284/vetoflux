from dataclasses import dataclass, field
from typing import NamedTuple

from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget


class Span(NamedTuple):
    """A half-open range in one text."""

    kind: DetectionKind
    start: int
    end: int


@dataclass(frozen=True)
class Detection:
    """A place in a JSON document. The range counts UTF-16 code units, as JavaScript does."""

    kind: DetectionKind
    # Security: left out of repr, because a pointer can hold a key that is itself personal data.
    json_pointer: str = field(repr=False)
    target: DetectionTarget
    start: int
    end: int
