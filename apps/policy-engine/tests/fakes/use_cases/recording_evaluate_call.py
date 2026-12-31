import asyncio

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.evaluate_call import (
    EvaluationRequest,
    EvaluationResult,
)
from policy_engine.domain.entities.decision import Decision
from policy_engine.domain.enums.decision_reason import DecisionReason
from policy_engine.domain.enums.verdict import Verdict

NOTHING_MATCHED = EvaluationResult(
    decision=Decision(
        verdict=Verdict.ALLOW,
        reason=DecisionReason.NO_RULE_MATCHED,
        deciding_rule_key="",
        matched_rules=(),
        approval_route="",
        agent_message="",
    ),
    detections=(),
    policy_version_no=3,
)


class RecordingEvaluateCall:
    """Answers with one result or one error. With `hold`, a call waits until it is set."""

    def __init__(
        self,
        result: EvaluationResult = NOTHING_MATCHED,
        *,
        error: BaseException | None = None,
        hold: asyncio.Event | None = None,
    ) -> None:
        self._result = result
        self._error = error
        self._hold = hold
        self.requests: list[EvaluationRequest] = []
        self.stopwatches: list[Stopwatch] = []
        self.cancelled = asyncio.Event()

    async def execute(self, request: EvaluationRequest, stopwatch: Stopwatch) -> EvaluationResult:
        self.requests.append(request)
        self.stopwatches.append(stopwatch)
        if self._hold:
            try:
                await self._hold.wait()
            except asyncio.CancelledError:
                self.cancelled.set()
                raise
        if self._error:
            raise self._error
        return self._result
