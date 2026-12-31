from dataclasses import dataclass, field
from typing import Protocol

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.domain.entities.decision import Decision
from policy_engine.domain.entities.tool_call import ToolCall
from policy_engine.domain.value_objects.bundle_hash import BundleHash
from policy_engine.domain.value_objects.detection import Detection


@dataclass(frozen=True)
class EvaluationRequest:
    workspace_id: str
    policy_version_id: str
    bundle_hash: BundleHash
    # Empty on the first try. The caller adds it when this process does not know the hash.
    bundle: bytes = field(repr=False)
    call: ToolCall
    # Counted from the moment the call arrived. None when the caller set no deadline.
    caller_waits_ms: float | None


@dataclass(frozen=True)
class EvaluationResult:
    decision: Decision
    # Sent back for a blocked call too, so the caller can mask what it records.
    detections: tuple[Detection, ...]
    policy_version_no: int


class EvaluateCall(Protocol):
    async def execute(
        self, request: EvaluationRequest, stopwatch: Stopwatch
    ) -> EvaluationResult: ...
