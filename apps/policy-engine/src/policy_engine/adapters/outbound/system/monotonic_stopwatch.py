import time


class MonotonicStopwatch:
    """Starts when it is made. Unlike the wall clock, its clock never jumps or goes back."""

    def __init__(self) -> None:
        self._started = time.monotonic()

    def elapsed_ms(self) -> float:
        return (time.monotonic() - self._started) * 1000
