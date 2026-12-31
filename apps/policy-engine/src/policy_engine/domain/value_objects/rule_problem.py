from dataclasses import dataclass

from policy_engine.domain.enums.rule_problem import RuleProblemCode


@dataclass(frozen=True)
class RuleProblem:
    # Empty when the problem is about the policy as a whole.
    rule_key: str
    code: RuleProblemCode
    # From 1. 0 means the problem has no place in the expression.
    line: int = 0
    column: int = 0
