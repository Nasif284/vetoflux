import asyncio

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.scan_tool_definition import (
    ToolDefinitionScan,
    ToolDefinitionToScan,
)
from policy_engine.domain.enums.tool_finding import SuggestionConfidence
from policy_engine.domain.services.label_suggestion import LabelSuggestion

NO_LABELS = LabelSuggestion(False, False, False, False, SuggestionConfidence.LOW)
NO_FINDINGS = ToolDefinitionScan((), NO_LABELS)


class RecordingScanToolDefinition:
    """Answers with one result or one error. With `hold`, a call waits until it is set."""

    def __init__(
        self,
        result: ToolDefinitionScan = NO_FINDINGS,
        *,
        error: BaseException | None = None,
        hold: asyncio.Event | None = None,
    ) -> None:
        self._result = result
        self._error = error
        self._hold = hold
        self.definitions: list[ToolDefinitionToScan] = []
        self.stopwatches: list[Stopwatch] = []

    async def execute(
        self, definition: ToolDefinitionToScan, stopwatch: Stopwatch
    ) -> ToolDefinitionScan:
        self.definitions.append(definition)
        self.stopwatches.append(stopwatch)
        if self._hold:
            await self._hold.wait()
        if self._error:
            raise self._error
        return self._result
