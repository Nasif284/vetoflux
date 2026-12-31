from enum import StrEnum


class ToolFindingKind(StrEnum):
    INSTRUCTION_IN_DESCRIPTION = "instruction_in_description"
    HIDDEN_TEXT = "hidden_text"
    SECRET_REQUESTED = "secret_requested"  # noqa: S105


class FindingSeverity(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class SuggestionConfidence(StrEnum):
    LOW = "low"
    HIGH = "high"
