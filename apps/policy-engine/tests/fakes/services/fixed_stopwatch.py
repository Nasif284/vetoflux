class FixedStopwatch:
    """Gives each reading in turn, then repeats the last one."""

    def __init__(self, *readings_ms: float) -> None:
        self._readings = list(readings_ms) or [0.0]

    def elapsed_ms(self) -> float:
        return self._readings.pop(0) if len(self._readings) > 1 else self._readings[0]
