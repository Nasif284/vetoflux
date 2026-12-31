from dataclasses import dataclass, field
from typing import Protocol

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.domain.value_objects.detection import Detection


@dataclass(frozen=True)
class ContentToScan:
    """Either a JSON document or a plain text."""

    # Security: real results and prompts, so not in repr.
    json: bytes | None = field(default=None, repr=False)
    text: str | None = field(default=None, repr=False)
    # Counted from the moment the call arrived. None when the caller set no deadline.
    caller_waits_ms: float | None = None


@dataclass(frozen=True)
class ContentScan:
    # Sorted. Phrases that speak to the model are signals and may overlap what is to be masked.
    detections: tuple[Detection, ...]
    # The size in UTF-8. The caller compares it with what it sent.
    scanned_bytes: int


class ScanContent(Protocol):
    async def execute(self, content: ContentToScan, stopwatch: Stopwatch) -> ContentScan: ...
