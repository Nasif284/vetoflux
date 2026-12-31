import hashlib
from dataclasses import dataclass
from typing import Self

from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors

SHA256_BYTES = 32


@dataclass(frozen=True)
class BundleHash:
    """The SHA-256 of a policy bundle: which policy, byte for byte."""

    value: bytes

    def __post_init__(self) -> None:
        if len(self.value) != SHA256_BYTES:
            raise PolicyEngineErrors.validation_failed()

    @classmethod
    def of(cls, data: bytes) -> Self:
        return cls(hashlib.sha256(data).digest())
