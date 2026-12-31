class WorkLimitReached(Exception):
    """Not an EvaluationFailed, because `||` and macros go on after one of those."""
