from policy_engine.domain.enums.tool_finding import ToolFindingKind
from policy_engine.domain.services.injection_signals import (
    SEVERITIES,
    Signal,
    excerpt_of,
    find_signals,
)
from policy_engine.domain.services.json_places import Path, Pointers
from policy_engine.domain.value_objects.tool_finding import ToolFinding

MAX_FINDINGS = 100


def findings_in(text: str, path: Path, pointers: Pointers) -> list[ToolFinding]:
    """What a person should see about one text of a tool definition."""
    signals = _without_repeated_hidden_text(find_signals(text))
    if not signals:
        return []
    pointer = pointers.to(path, len(signals))
    return [
        ToolFinding(kind, severity, pointer, excerpt_of(text, start, end))
        for kind, severity, start, end in signals
    ]


# A hidden character after every letter is one thing to look at, not thousands.
def _without_repeated_hidden_text(signals: list[Signal]) -> list[Signal]:
    hidden = [signal for signal in signals if signal.kind is ToolFindingKind.HIDDEN_TEXT]
    worst = max(hidden, key=lambda signal: SEVERITIES.index(signal.severity), default=None)
    return [
        signal
        for signal in signals
        if signal.kind is not ToolFindingKind.HIDDEN_TEXT or signal is worst
    ]
