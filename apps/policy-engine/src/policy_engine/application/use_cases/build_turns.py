import asyncio
from collections.abc import Callable

# Shorter pauses would cost more than the work, because a timer is only exact to about 1 ms.
WORK_SECONDS = 0.002


class BuildTurns:
    """Lets the builds of all policies take turns, one rule at a time."""

    def __init__(self) -> None:
        self._turn = asyncio.Lock()
        self._worked = 0.0

    async def run[Result](self, work: Callable[[], Result]) -> Result:
        async with self._turn:
            clock = asyncio.get_running_loop().time
            started = clock()
            try:
                return work()
            finally:
                self._worked += clock() - started
                pause = self._worked if self._worked >= WORK_SECONDS else 0.0
                if pause:
                    self._worked = 0.0
                # Security: other workspaces' calls get as much time as the builds have used.
                await asyncio.sleep(pause)
