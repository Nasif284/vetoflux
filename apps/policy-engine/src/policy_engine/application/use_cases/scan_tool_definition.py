from functools import partial

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.scan_tool_definition import (
    ToolDefinitionScan,
    ToolDefinitionToScan,
)
from policy_engine.application.use_cases.build_turns import BuildTurns
from policy_engine.application.use_cases.time_budget import TimeBudget
from policy_engine.domain.services.json_places import Pointers, places_in
from policy_engine.domain.services.label_suggestion import suggest_labels
from policy_engine.domain.services.tool_findings import MAX_FINDINGS, findings_in
from policy_engine.domain.value_objects.json_document import JsonDocument, JsonLimits
from policy_engine.domain.value_objects.tool_finding import ToolFinding

# S4 waits 2 s.
TIME_BUDGET_MS = 1_500
DEFINITION_LIMITS = JsonLimits(max_bytes=64 * 1024, max_values=5_000, max_depth=100)


class ScanToolDefinitionUseCase:
    """Looks for hidden instructions in what an upstream says about its tool."""

    def __init__(self) -> None:
        # Security: a large definition takes turns with the tool calls of other workspaces.
        self._turns = BuildTurns()

    async def execute(
        self, definition: ToolDefinitionToScan, stopwatch: Stopwatch
    ) -> ToolDefinitionScan:
        budget = TimeBudget(stopwatch, TIME_BUDGET_MS)
        budget.left_ms()
        root = JsonDocument.parse(definition.definition_json, DEFINITION_LIMITS).root
        pointers = Pointers(MAX_FINDINGS)
        findings: list[ToolFinding] = []
        for path, _, value in places_in(root):
            if isinstance(value, str):
                budget.left_ms()
                findings += await self._turns.run(partial(findings_in, value, path, pointers))
        budget.left_ms()
        labels = suggest_labels(definition.tool_name, root.get("annotations"))
        return ToolDefinitionScan(tuple(findings), labels)
