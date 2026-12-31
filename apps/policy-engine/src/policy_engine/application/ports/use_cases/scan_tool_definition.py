from dataclasses import dataclass, field
from typing import Protocol

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.domain.services.label_suggestion import LabelSuggestion
from policy_engine.domain.value_objects.tool_finding import ToolFinding


@dataclass(frozen=True)
class ToolDefinitionToScan:
    tool_name: str
    # As the upstream sent it, so not in repr.
    definition_json: bytes = field(repr=False)


@dataclass(frozen=True)
class ToolDefinitionScan:
    """Hints for a person. No findings never means that the tool is safe."""

    findings: tuple[ToolFinding, ...]
    suggested_labels: LabelSuggestion


class ScanToolDefinition(Protocol):
    async def execute(
        self, definition: ToolDefinitionToScan, stopwatch: Stopwatch
    ) -> ToolDefinitionScan: ...
