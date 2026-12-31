import asyncio
import selectors
from collections.abc import Callable, Coroutine
from functools import partial
from itertools import pairwise
from typing import Any

import pytest

from policy_engine.application.use_cases.build_turns import BuildTurns


class Clock:
    """The time of the loop. It moves only when work spends it or the loop waits for a timer."""

    def __init__(self) -> None:
        self.now = 0.0


class SkippingSelector(selectors.DefaultSelector):
    def __init__(self, clock: Clock) -> None:
        super().__init__()
        self._clock = clock

    def select(self, timeout: float | None = None) -> list[tuple[selectors.SelectorKey, int]]:
        if timeout:
            self._clock.now += timeout
        return super().select(0)


class FakeTimeLoop(asyncio.SelectorEventLoop):
    def __init__(self) -> None:
        self.clock = Clock()
        super().__init__(SkippingSelector(self.clock))

    def time(self) -> float:
        return self.clock.now


def run_in_fake_time(scenario: Callable[[Clock], Coroutine[Any, Any, None]]) -> None:
    loop = FakeTimeLoop()

    async def limited() -> None:
        # A turn that never comes would otherwise hang the test run.
        async with asyncio.timeout(60):
            await scenario(loop.clock)

    try:
        loop.run_until_complete(limited())
    finally:
        loop.close()


class Timeline:
    """Work that takes time, and when each piece started and ended."""

    def __init__(self, clock: Clock) -> None:
        self._clock = clock
        self.spans: list[tuple[float, float]] = []

    def work(self, seconds: float) -> Callable[[], None]:
        def spend() -> None:
            started = self._clock.now
            self._clock.now += seconds
            self.spans.append((started, self._clock.now))

        return spend

    def pauses(self) -> list[float]:
        return [
            start - end for (_, end), (start, _) in zip(self.spans, self.spans[1:], strict=False)
        ]


def test_gives_the_result_of_the_work() -> None:
    async def scenario(_clock: Clock) -> None:
        assert await BuildTurns().run(lambda: "built") == "built"

    run_in_fake_time(scenario)


def test_lets_the_error_of_the_work_through_unchanged_and_serves_the_next() -> None:
    error = ValueError("broken")

    def fail() -> None:
        raise error

    async def scenario(_clock: Clock) -> None:
        turns = BuildTurns()
        with pytest.raises(ValueError) as caught:
            await turns.run(fail)

        assert caught.value is error
        assert await turns.run(lambda: 2) == 2

    run_in_fake_time(scenario)


def test_lets_the_loop_go_round_between_two_pieces_of_work() -> None:
    events: list[str] = []
    stop = asyncio.Event()

    async def other_work() -> None:
        while not stop.is_set():
            events.append("other")
            await asyncio.sleep(0)

    async def scenario(_clock: Clock) -> None:
        turns = BuildTurns()
        other = asyncio.create_task(other_work())
        await asyncio.gather(*(turns.run(partial(events.append, "work")) for _ in range(5)))
        stop.set()
        await other

    run_in_fake_time(scenario)

    worked = [position for position, event in enumerate(events) if event == "work"]
    assert len(worked) == 5
    assert all(after - before > 1 for before, after in pairwise(worked))


def test_pauses_as_long_as_slow_work_took() -> None:
    async def scenario(clock: Clock) -> None:
        turns, timeline = BuildTurns(), Timeline(clock)

        await asyncio.gather(*(turns.run(timeline.work(seconds)) for seconds in (0.005, 0.009, 0)))

        assert timeline.pauses() == pytest.approx([0.005, 0.009])

    run_in_fake_time(scenario)


def test_adds_up_quick_work_and_pauses_once_it_reaches_2_ms() -> None:
    async def scenario(clock: Clock) -> None:
        turns, timeline = BuildTurns(), Timeline(clock)

        await asyncio.gather(*(turns.run(timeline.work(0.0015)) for _ in range(5)))

        assert timeline.pauses() == pytest.approx([0, 0.003, 0, 0.003])

    run_in_fake_time(scenario)


def test_a_caller_that_arrives_during_a_pause_waits_for_its_end() -> None:
    async def scenario(clock: Clock) -> None:
        turns, timeline = BuildTurns(), Timeline(clock)
        first = asyncio.create_task(turns.run(timeline.work(0.005)))
        while not timeline.spans:
            await asyncio.sleep(0)

        await turns.run(timeline.work(0))
        await first

        assert timeline.pauses() == pytest.approx([0.005])

    run_in_fake_time(scenario)


@pytest.mark.parametrize("seconds", [0.0, 0.005], ids=["quick", "slow"])
def test_waiting_builds_take_turns_in_the_order_they_came(seconds: float) -> None:
    order: list[str] = []

    async def scenario(clock: Clock) -> None:
        turns, timeline = BuildTurns(), Timeline(clock)

        def rule(name: str) -> None:
            order.append(name)
            timeline.work(seconds)()

        async def build(name: str) -> None:
            for _ in range(3):
                await turns.run(partial(rule, name))

        await asyncio.gather(build("a"), build("b"))

    run_in_fake_time(scenario)

    assert order == ["a", "b", "a", "b", "a", "b"]


def test_a_cancelled_caller_that_waits_does_not_run_and_blocks_nobody() -> None:
    order: list[str] = []

    async def scenario(_clock: Clock) -> None:
        turns = BuildTurns()
        calls = [
            asyncio.create_task(turns.run(partial(order.append, name)))
            for name in ("first", "cancelled", "last")
        ]
        await asyncio.sleep(0)
        calls[1].cancel()

        results = await asyncio.gather(*calls, return_exceptions=True)

        assert isinstance(results[1], asyncio.CancelledError)

    run_in_fake_time(scenario)

    assert order == ["first", "last"]


def test_a_caller_cancelled_during_its_pause_does_not_block_the_next() -> None:
    async def scenario(clock: Clock) -> None:
        turns, timeline = BuildTurns(), Timeline(clock)
        first = asyncio.create_task(turns.run(timeline.work(0.005)))
        while not timeline.spans:
            await asyncio.sleep(0)

        first.cancel()
        await asyncio.gather(first, return_exceptions=True)
        await turns.run(timeline.work(0))

        assert len(timeline.spans) == 2

    run_in_fake_time(scenario)
