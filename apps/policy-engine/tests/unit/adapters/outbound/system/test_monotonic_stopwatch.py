import time
from itertools import pairwise

import pytest

from policy_engine.adapters.outbound.system.monotonic_stopwatch import MonotonicStopwatch
from policy_engine.application.ports.services.stopwatch import Stopwatch


@pytest.mark.parametrize("wall_clock", [0.0, 4e9], ids=["set-back", "set-ahead"])
def test_is_not_moved_by_a_changed_wall_clock(
    monkeypatch: pytest.MonkeyPatch, wall_clock: float
) -> None:
    stopwatch: Stopwatch = MonotonicStopwatch()
    monkeypatch.setattr(time, "time", lambda: wall_clock)
    monkeypatch.setattr(time, "time_ns", lambda: int(wall_clock * 1e9))

    assert 0 <= stopwatch.elapsed_ms() < 1_000


def test_never_goes_back() -> None:
    stopwatch = MonotonicStopwatch()

    readings = [stopwatch.elapsed_ms() for _ in range(1_000)]

    assert readings[0] >= 0
    assert all(earlier <= later for earlier, later in pairwise(readings))


def test_starts_when_it_is_made_and_counts_milliseconds() -> None:
    stopwatch = MonotonicStopwatch()
    time.sleep(0.02)

    assert 19 <= stopwatch.elapsed_ms() < 1_000


def test_each_one_has_its_own_start() -> None:
    older = MonotonicStopwatch()
    time.sleep(0.02)
    newer = MonotonicStopwatch()

    newer_ms = newer.elapsed_ms()

    assert older.elapsed_ms() - newer_ms >= 19
