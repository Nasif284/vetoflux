import json
from dataclasses import asdict

from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.enums.rule_action import RuleAction
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors


class FakeBundleCodec:
    def __init__(self, size: int | None = None) -> None:
        self._size = size
        self.encoded: list[PolicyDefinition] = []
        self.decoded: list[bytes] = []

    def encode(self, policy: PolicyDefinition) -> bytes:
        self.encoded.append(policy)
        if self._size is not None:
            return b"x" * self._size
        return json.dumps(asdict(policy), sort_keys=True).encode()

    def decode(self, bundle: bytes) -> PolicyDefinition:
        self.decoded.append(bundle)
        policy = _read(bundle)
        if policy is None:
            raise PolicyEngineErrors.validation_failed()
        return policy


def _read(bundle: bytes) -> PolicyDefinition | None:
    try:
        members = json.loads(bundle)
        rules = tuple(
            RuleDefinition(
                **{
                    **rule,
                    "action": None if rule["action"] is None else RuleAction(rule["action"]),
                }
            )
            for rule in members["rules"]
        )
        return PolicyDefinition(**{**members, "rules": rules})
    except (ValueError, KeyError, TypeError):
        return None
