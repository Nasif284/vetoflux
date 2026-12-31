import asyncio
import ctypes
from typing import cast

import pytest
from structlog.typing import FilteringBoundLogger

from policy_engine import worker
from policy_engine.adapters.outbound.config.policy_engine_config import PolicyEngineConfig
from tests.support.service_process import free_port


class SaidReady(Exception):
    pass


class BeatsAtReady:
    """Notes the heartbeat when the worker says that it is ready, then ends the worker."""

    def __init__(self, beats: ctypes.c_uint64) -> None:
        self._beats = beats
        self.count: int | None = None

    def info(self, message: str, **_fields: object) -> None:
        if message == "worker_ready":
            self.count = self._beats.value
            raise SaidReady


def test_a_worker_beats_before_it_says_that_it_is_ready() -> None:
    beats = ctypes.c_uint64(0)
    logger = BeatsAtReady(beats)
    config = PolicyEngineConfig("127.0.0.1", free_port(), "info", 1, None)

    with pytest.raises(SaidReady):
        asyncio.run(worker._serve(config, cast(FilteringBoundLogger, logger), beats))

    assert logger.count == 1
