import pytest

from policy_engine.adapters.inbound.grpc.mappers import PROBLEM_MESSAGES
from policy_engine.domain.enums.rule_problem import RuleProblemCode


@pytest.mark.parametrize("code", list(RuleProblemCode))
def test_every_rule_problem_has_a_text(code: RuleProblemCode) -> None:
    assert PROBLEM_MESSAGES[code].strip()


def test_no_two_rule_problems_share_a_text() -> None:
    assert len(set(PROBLEM_MESSAGES.values())) == len(RuleProblemCode)
