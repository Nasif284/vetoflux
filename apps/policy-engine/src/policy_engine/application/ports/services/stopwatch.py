from typing import Protocol


class Stopwatch(Protocol):
    """Runs since the call arrived. Each call has its own."""

    def elapsed_ms(self) -> float: ...
