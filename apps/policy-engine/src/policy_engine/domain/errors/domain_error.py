from enum import StrEnum


class ErrorCode(StrEnum):
    """The codes of `packages/errors/catalog.yaml` that S2 uses."""

    VALIDATION_FAILED = "VF_VALIDATION_FAILED"
    TOO_MANY_RULES = "VF_TOO_MANY_RULES"
    PAYLOAD_TOO_LARGE = "VF_PAYLOAD_TOO_LARGE"
    POLICY_VERSION_UNKNOWN = "VF_POLICY_VERSION_UNKNOWN"
    DEPENDENCY_UNAVAILABLE = "VF_DEPENDENCY_UNAVAILABLE"
    INTERNAL = "VF_INTERNAL"


class DomainError(Exception):
    """An expected failure. Make one with a factory in `policy_engine_errors`."""

    def __init__(self, code: ErrorCode, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
