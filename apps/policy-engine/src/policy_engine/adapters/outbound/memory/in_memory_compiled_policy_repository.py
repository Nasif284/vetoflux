from collections import OrderedDict

from policy_engine.domain.entities.compiled_policy import CompiledPolicy
from policy_engine.domain.value_objects.bundle_hash import BundleHash

MAX_POLICIES = 200


class InMemoryCompiledPolicyRepository:
    """Keeps the policies that were used last. A forgotten one is sent again by the caller."""

    def __init__(self, max_policies: int = MAX_POLICIES) -> None:
        self._max_policies = max_policies
        # The least recently used policy comes first.
        self._policies: OrderedDict[tuple[str, BundleHash], CompiledPolicy] = OrderedDict()

    def get(self, workspace_id: str, bundle_hash: BundleHash) -> CompiledPolicy | None:
        # Security: the workspace is part of the key, so no workspace can get another's policy.
        key = (workspace_id, bundle_hash)
        policy = self._policies.get(key)
        if policy is not None:
            self._policies.move_to_end(key)
        return policy

    def put(self, policy: CompiledPolicy) -> None:
        key = (policy.workspace_id, policy.bundle_hash)
        self._policies[key] = policy
        self._policies.move_to_end(key)
        if len(self._policies) > self._max_policies:
            self._policies.popitem(last=False)
