from policy_engine.domain.entities.compiled_policy import CompiledPolicy
from policy_engine.domain.value_objects.bundle_hash import BundleHash


class InMemoryCompiledPolicyRepository:
    def __init__(self) -> None:
        self._policies: dict[tuple[str, BundleHash], CompiledPolicy] = {}
        self.puts: list[CompiledPolicy] = []

    def get(self, workspace_id: str, bundle_hash: BundleHash) -> CompiledPolicy | None:
        return self._policies.get((workspace_id, bundle_hash))

    def put(self, policy: CompiledPolicy) -> None:
        self.puts.append(policy)
        self._policies[policy.workspace_id, policy.bundle_hash] = policy
