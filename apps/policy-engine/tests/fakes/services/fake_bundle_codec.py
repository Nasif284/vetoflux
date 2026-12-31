import json
from dataclasses import asdict

from policy_engine.domain.entities.policy_definition import PolicyDefinition


class FakeBundleCodec:
    def __init__(self, size: int | None = None) -> None:
        self._size = size
        self.encoded: list[PolicyDefinition] = []

    def encode(self, policy: PolicyDefinition) -> bytes:
        self.encoded.append(policy)
        if self._size is not None:
            return b"x" * self._size
        return json.dumps(asdict(policy), sort_keys=True).encode()
