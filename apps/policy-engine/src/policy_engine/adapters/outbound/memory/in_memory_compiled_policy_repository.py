from collections import OrderedDict

from policy_engine.domain.entities.compiled_policy import CompiledPolicy
from policy_engine.domain.value_objects.bundle_hash import BundleHash

MAX_POLICIES = 200
# Security: a rule takes up to about 60 times its text, so this is about 250 MB in every worker.
MAX_BUNDLE_BYTES_TOGETHER = 4 * 1024 * 1024


class InMemoryCompiledPolicyRepository:
    """Keeps the policies that were used last. A forgotten one is sent again by the caller."""

    def __init__(
        self,
        max_policies: int = MAX_POLICIES,
        max_bundle_bytes: int = MAX_BUNDLE_BYTES_TOGETHER,
    ) -> None:
        self._max_policies = max_policies
        self._max_bundle_bytes = max_bundle_bytes
        self._bundle_bytes = 0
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
        replaced = self._policies.pop(key, None)
        if replaced:
            self._bundle_bytes -= replaced.bundle_bytes
        self._policies[key] = policy
        self._bundle_bytes += policy.bundle_bytes
        while (
            len(self._policies) > self._max_policies or self._bundle_bytes > self._max_bundle_bytes
        ):
            _, forgotten = self._policies.popitem(last=False)
            self._bundle_bytes -= forgotten.bundle_bytes
