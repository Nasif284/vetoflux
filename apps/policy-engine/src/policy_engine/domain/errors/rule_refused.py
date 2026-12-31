from policy_engine.domain.enums.rule_problem import RuleProblemCode


class RuleRefused(Exception):
    """A rule that must not run. Says where the problem is, and never quotes the rule."""

    def __init__(self, code: RuleProblemCode, line: int, column: int) -> None:
        super().__init__(f"{code} at line {line}, column {column}")
        self.code = code
        self.line = line
        self.column = column
