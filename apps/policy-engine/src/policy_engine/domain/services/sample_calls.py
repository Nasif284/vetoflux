from policy_engine.domain.errors.evaluation_failed import EvaluationFailed
from policy_engine.domain.services.cel_fields import CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import SqlGuard


def _sample_call(*, flag: bool, environment: str) -> CallFacts:
    return {
        "agent": {"name": "sample-agent", "environment": environment},
        "call": {"kind": "tool"},
        "tool": {
            "name": "sample_tool",
            "upstream": "sample-upstream",
            "reads_private": flag,
            "reads_untrusted": flag,
            "sends_external": flag,
            "writes_data": flag,
            "can_receive_pii": flag,
        },
        "session": {"id": "sample-session", "read_private": flag, "read_untrusted": flag},
        "pii": {"found": flag, "kinds": ["EMAIL"] if flag else []},
        "model": {"provider": "", "name": ""},
        "cost": {"estimate_usd": 0.0},
        # Empty, so a rule that needs an argument without asking has() for it shows up.
        "args": {},
    }


# Two opposite calls, so a guard such as tool.sends_external is open in one of them.
SAMPLE_CALLS = (
    _sample_call(flag=False, environment="staging"),
    _sample_call(flag=True, environment="production"),
)


def answers_samples(condition: CelRule) -> bool:
    """False when the rule fails for a made-up call, as it then would for many real ones."""
    try:
        for facts in SAMPLE_CALLS:
            condition.is_match(facts, SqlGuard())
    except EvaluationFailed:
        return False
    return True
