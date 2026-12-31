from dataclasses import dataclass

from policy_engine.domain.entities.rule import Rule
from policy_engine.domain.value_objects.bundle_hash import BundleHash


@dataclass(frozen=True)
class CompiledPolicy:
    """One published version of a workspace's policy, with every rule ready to run."""

    workspace_id: str
    policy_version_id: str
    policy_version_no: int
    bundle_hash: BundleHash
    rules: tuple[Rule, ...]
