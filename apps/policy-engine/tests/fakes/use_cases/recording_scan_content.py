import asyncio

from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.scan_content import ContentScan, ContentToScan

NOTHING_FOUND = ContentScan((), 0)


class RecordingScanContent:
    """Answers with one result or one error. With `hold`, a call waits until it is set."""

    def __init__(
        self,
        result: ContentScan = NOTHING_FOUND,
        *,
        error: BaseException | None = None,
        hold: asyncio.Event | None = None,
    ) -> None:
        self._result = result
        self._error = error
        self._hold = hold
        self.contents: list[ContentToScan] = []
        self.stopwatches: list[Stopwatch] = []

    async def execute(self, content: ContentToScan, stopwatch: Stopwatch) -> ContentScan:
        self.contents.append(content)
        self.stopwatches.append(stopwatch)
        if self._hold:
            await self._hold.wait()
        if self._error:
            raise self._error
        return self._result
