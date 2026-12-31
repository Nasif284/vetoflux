from typing import Protocol

from policy_engine.domain.entities.compiled_policy import CompiledPolicy
from policy_engine.domain.value_objects.bundle_hash import BundleHash


class CompiledPolicyRepository(Protocol):
    """A memory, not a record: it may forget a policy at any time."""

    def get(self, workspace_id: str, bundle_hash: BundleHash) -> CompiledPolicy | None:
        """Security: finds only policies of this workspace, also when two have the same hash."""
        ...

    def put(self, policy: CompiledPolicy) -> None: ...
