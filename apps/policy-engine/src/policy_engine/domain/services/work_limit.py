from policy_engine.domain.errors.work_limit_reached import WorkLimitReached

# About 20 ms at worst. One unit is about the time to compare two short values.
MAX_WORK = 100_000
CHARACTERS_PER_UNIT = 500
# Python searches for a longer text in another way, which takes no longer than this.
SLOWEST_PIECE = 100


class WorkLimit:
    """Counts what one run of a rule compares. A count, so a call never has two verdicts."""

    def __init__(self) -> None:
        self._left = MAX_WORK

    def spend(self, units: int) -> None:
        self._left -= units
        if self._left < 0:
            raise WorkLimitReached

    def spend_on_text(self, text: str) -> None:
        self.spend(1 + len(text) // CHARACTERS_PER_UNIT)

    def spend_on_search(self, text: str, piece: str) -> None:
        # Security: "aaab" in a long row of "a" is compared again at every place.
        steps = len(text) * min(len(piece), SLOWEST_PIECE)
        self.spend(1 + steps // CHARACTERS_PER_UNIT)
