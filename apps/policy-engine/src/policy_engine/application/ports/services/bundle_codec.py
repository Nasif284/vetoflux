from typing import Protocol

from policy_engine.domain.entities.policy_definition import PolicyDefinition


class BundleCodec(Protocol):
    def encode(self, policy: PolicyDefinition) -> bytes:
        """The same policy always gives the same bytes, because their hash names it."""
        ...

    def decode(self, bundle: bytes) -> PolicyDefinition:
        """Raises the validation error for bytes it cannot read or too many rules, no more."""
        ...
