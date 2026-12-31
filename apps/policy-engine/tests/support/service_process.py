"""Runs `python -m policy_engine.main` as its own process group and reads what it writes."""

import asyncio
import json
import os
import signal
import socket
import sys
import threading
import time
from collections.abc import Callable, Coroutine, Iterator, Mapping
from contextlib import contextmanager, suppress
from pathlib import Path

START_TIMEOUT_S = 20.0

type LogLine = dict[str, object]


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port: int = probe.getsockname()[1]
        return port


def until(condition: Callable[[], bool], what: str, timeout: float = 10.0) -> None:
    deadline = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < deadline, f"not within {timeout} s: {what}"
        time.sleep(0.02)


def _process_state(pid: int) -> tuple[str, int] | None:
    """State letter and process group, or None when there is no such process."""
    try:
        stat = Path(f"/proc/{pid}/stat").read_text()
    except OSError:
        return None
    fields = stat.rsplit(")", 1)[1].split()
    return fields[0], int(fields[2])


def is_running(pid: int) -> bool:
    state = _process_state(pid)
    return state is not None and state[0] != "Z"


class ServiceProcess:
    def __init__(self, folder: Path, settings: Mapping[str, str], workers: int) -> None:
        self.port = free_port()
        self.workers = workers
        # Only what is set here, so a variable of the developer's shell cannot change a test.
        inherited = {
            name: os.environ[name] for name in ("PATH", "PYTHONPATH") if name in os.environ
        }
        env = inherited | {
            "HOST": "127.0.0.1",
            "PORT": str(self.port),
            "WORKER_PROCESSES": str(workers),
        }
        self._out = folder / "stdout"
        self._err = folder / "stderr"
        # The loop only starts the process and waits for it. Files, so no pipe can fill up.
        self._loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._loop.run_forever, daemon=True)
        self._thread.start()
        self._process = self._run(self._spawn(env | dict(settings)))
        self.pid = self._process.pid

    async def _spawn(self, env: dict[str, str]) -> asyncio.subprocess.Process:
        with self._out.open("wb") as out, self._err.open("wb") as err:
            return await asyncio.create_subprocess_exec(
                sys.executable,
                "-m",
                "policy_engine.main",
                env=env,
                stdout=out,
                stderr=err,
                start_new_session=True,
            )

    def _run[Result](
        self, work: Coroutine[object, object, Result], timeout: float = START_TIMEOUT_S
    ) -> Result:
        return asyncio.run_coroutine_threadsafe(work, self._loop).result(timeout)

    def stdout(self) -> str:
        return self._out.read_text(errors="replace")

    def stderr(self) -> str:
        return self._err.read_text(errors="replace")

    def log_lines(self) -> list[LogLine]:
        # The last piece is empty, or a line that is still being written.
        return [json.loads(line) for line in self.stdout().split("\n")[:-1]]

    def lines(self, msg: str) -> list[LogLine]:
        return [line for line in self.log_lines() if line.get("msg") == msg]

    def wait_for(self, msg: str, count: int = 1, timeout: float = 10.0) -> list[LogLine]:
        deadline = time.monotonic() + timeout
        while True:
            # Read after the check, so no line written just before the end is missed.
            code = self._process.returncode
            found = self.lines(msg)
            if len(found) >= count:
                return found
            assert code is None, (
                f"the process ended with code {code} before {count} x {msg}\n"
                f"{self.stdout()}{self.stderr()}"
            )
            assert time.monotonic() < deadline, f"no {count} x {msg} within {timeout} s"
            time.sleep(0.02)

    def worker_pids(self) -> list[int]:
        return [int(str(line["worker"])) for line in self.lines("worker_ready")]

    def wait_until_ready(self) -> None:
        self.wait_for("worker_ready", self.workers, START_TIMEOUT_S)

    def send_signal(self, number: signal.Signals) -> None:
        os.kill(self.pid, number)

    def wait_exit(self, timeout: float = 10.0) -> int:
        return self._run(asyncio.wait_for(self._process.wait(), timeout), timeout + 1)

    def group_members(self) -> list[int]:
        members = []
        for entry in Path("/proc").iterdir():
            state = _process_state(int(entry.name)) if entry.name.isdigit() else None
            if state is not None and state[0] != "Z" and state[1] == self.pid:
                members.append(int(entry.name))
        return members

    def wait_until_all_gone(self, timeout: float = 5.0) -> None:
        until(lambda: not self.group_members(), "every process of the service ended", timeout)

    def close(self) -> None:
        try:
            with suppress(ProcessLookupError):
                os.killpg(self.pid, signal.SIGKILL)
            self.wait_exit()
        finally:
            self._loop.call_soon_threadsafe(self._loop.stop)
            self._thread.join(5)
            self._loop.close()


@contextmanager
def service_process(
    folder: Path, settings: Mapping[str, str] | None = None, *, workers: int = 1
) -> Iterator[ServiceProcess]:
    """Starts the service and kills its whole process group at the end, whatever happened."""
    service = ServiceProcess(folder, settings or {}, workers)
    try:
        yield service
    finally:
        service.close()
