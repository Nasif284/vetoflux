"""S2's parent process: starts the workers, replaces dead or stuck ones, and stops them."""

import ctypes
import multiprocessing
import os
import signal
import sys
import time
from types import FrameType

from structlog.typing import FilteringBoundLogger

from policy_engine.adapters.outbound.config.policy_engine_config import (
    ConfigError,
    PolicyEngineConfig,
    load_policy_engine_config,
)
from policy_engine.adapters.outbound.config.tls_files import read_tls_files
from policy_engine.adapters.outbound.logging.crash_logs import route_crashes
from policy_engine.adapters.outbound.logging.json_logger import create_logger
from policy_engine.adapters.outbound.logging.library_logs import route_library_logs
from policy_engine.worker import STOP_GRACE_SECONDS, run_worker

CHECK_SECONDS = 0.2
# Counted in checks, not in time: after the machine slept, no worker has had a chance to beat.
MAX_SILENT_CHECKS = 5
MAX_START_CHECKS = 150
# A worker that cannot start is not tried again at once, or the attempts would eat the CPU.
RESTART_PAUSE_CHECKS = 25
# spawn, because gRPC does not survive a fork.
SPAWN = multiprocessing.get_context("spawn")


class Worker:
    """One worker process and what the parent has seen of its heartbeat."""

    def __init__(self, config: PolicyEngineConfig) -> None:
        # Without a lock, because a worker that is killed could take the lock with it.
        self._beats = SPAWN.RawValue(ctypes.c_uint64, 0)
        self._last_beat = 0
        self._silent_checks = 0
        self._process = SPAWN.Process(target=run_worker, args=(config, self._beats), daemon=True)
        self._process.start()

    @property
    def pid(self) -> int | None:
        return self._process.pid

    @property
    def is_ready(self) -> bool:
        return self._last_beat > 0

    @property
    def is_dead(self) -> bool:
        return not self._process.is_alive()

    @property
    def is_stuck(self) -> bool:
        limit = MAX_SILENT_CHECKS if self.is_ready else MAX_START_CHECKS
        return self._silent_checks >= limit

    @property
    def may_be_replaced(self) -> bool:
        """For a dead worker."""
        return self.is_ready or self._silent_checks >= RESTART_PAUSE_CHECKS

    def check(self) -> None:
        beat = self._beats.value
        self._silent_checks = 0 if beat != self._last_beat else self._silent_checks + 1
        self._last_beat = beat

    def ask_to_stop(self) -> None:
        self._process.terminate()

    def stop_by(self, deadline: float) -> None:
        self._process.join(max(0.0, deadline - time.monotonic()))
        self.kill()

    def kill(self) -> None:
        self._process.kill()
        self._process.join()


class WorkerPool:
    def __init__(self, config: PolicyEngineConfig, logger: FilteringBoundLogger) -> None:
        self._config = config
        self._logger = logger
        self._workers: list[Worker] = []
        self._has_served = False
        self._stop_signal: signal.Signals | None = None

    def request_stop(self, number: int, _frame: FrameType | None) -> None:
        self._stop_signal = signal.Signals(number)

    def run(self) -> int:
        """Watches the workers until a stop signal. Returns the exit code."""
        self._workers = [Worker(self._config) for _ in range(self._config.worker_processes)]
        while self._stop_signal is None:
            time.sleep(CHECK_SECONDS)
            for worker in self._workers:
                worker.check()
            self._has_served = self._has_served or any(w.is_ready for w in self._workers)
            if not self._has_served and any(worker.is_dead for worker in self._workers):
                # A used port or a bad certificate: the next try would fail in the same way.
                self._stop_workers()
                return 1
            self._workers = [self._replace_if_needed(worker) for worker in self._workers]
        self._logger.info("stopping", signal=self._stop_signal.name)
        self._stop_workers()
        self._logger.info("stopped")
        return 0

    def _replace_if_needed(self, worker: Worker) -> Worker:
        if worker.is_dead:
            if not worker.may_be_replaced:
                return worker
            self._logger.error("worker_exited", worker=worker.pid)
        elif worker.is_stuck:
            self._logger.error("worker_stuck", worker=worker.pid)
            worker.kill()
        else:
            return worker
        return Worker(self._config)

    def _stop_workers(self) -> None:
        for worker in self._workers:
            worker.ask_to_stop()
        # A little more than the open calls get, because the worker stops by itself after them.
        deadline = time.monotonic() + STOP_GRACE_SECONDS + 2
        for worker in self._workers:
            worker.stop_by(deadline)


def main() -> int:
    try:
        config = load_policy_engine_config(os.environ)
        if config.tls is not None:
            read_tls_files(config.tls)
    except ConfigError as error:
        print(error, file=sys.stderr)
        return 1
    logger = create_logger(level=config.log_level, stream=sys.stdout)
    route_library_logs(logger)
    route_crashes(logger)
    pool = WorkerPool(config, logger)
    signal.signal(signal.SIGTERM, pool.request_stop)
    signal.signal(signal.SIGINT, pool.request_stop)
    return pool.run()


if __name__ == "__main__":
    sys.exit(main())
