class EvaluationFailed(Exception):
    """S2 cannot answer with certainty, so the call is blocked. Holds no input on purpose."""
