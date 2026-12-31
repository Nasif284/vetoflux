import os
import signal
import socket
import time
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import grpc
import pytest
from grpc_health.v1 import health_pb2
from vetoflux.policy.v1 import policy_engine_pb2 as proto

from tests.builders.messages import metadata_for, policy_rule, validate_request
from tests.support.certificates import Identity, make_authority, make_identity
from tests.support.grpc_calls import (
    HEALTH_CHECK,
    HEALTH_WATCH,
    SERVICE,
    health_code,
    health_status,
    open_channel,
    unary,
    validate,
)
from tests.support.service_process import ServiceProcess, is_running, service_process, until

SERVING = health_pb2.HealthCheckResponse.SERVING
NOT_SERVING = health_pb2.HealthCheckResponse.NOT_SERVING
TLS_VARIABLES = ("TLS_CERTIFICATE_FILE", "TLS_PRIVATE_KEY_FILE", "TLS_CLIENT_CA_FILE")


@pytest.fixture(scope="module")
def shared(tmp_path_factory: pytest.TempPathFactory) -> Iterator[ServiceProcess]:
    """Two workers, for the tests that leave the service as it is."""
    with service_process(tmp_path_factory.mktemp("shared"), workers=2) as service:
        service.wait_until_ready()
        yield service


def test_every_worker_says_it_serves_the_same_port(shared: ServiceProcess) -> None:
    ready = shared.lines("worker_ready")

    assert [line["port"] for line in ready] == [shared.port] * 2
    pids = shared.worker_pids()
    assert len({*pids, shared.pid}) == 3
    assert all(is_running(pid) for pid in pids)


@pytest.mark.parametrize("service", ["", SERVICE], ids=["server", "policy-engine"])
def test_health_is_serving(shared: ServiceProcess, service: str) -> None:
    with open_channel(shared.port) as channel:
        assert health_status(channel, service) == SERVING


def test_answers_a_real_call(shared: ServiceProcess) -> None:
    with open_channel(shared.port) as channel:
        assert validate(channel, validate_request(policy_rule())).valid


@pytest.mark.parametrize(
    ("size", "status"),
    [
        (3 * 1024 * 1024, grpc.StatusCode.INVALID_ARGUMENT),
        (4 * 1024 * 1024 + 1, grpc.StatusCode.RESOURCE_EXHAUSTED),
    ],
    ids=["under-4-mib-reaches-the-handler", "over-4-mib"],
)
def test_refuses_a_message_over_4_mib(
    shared: ServiceProcess, size: int, status: grpc.StatusCode
) -> None:
    with open_channel(shared.port) as channel, pytest.raises(grpc.RpcError) as refused:
        unary(channel, f"/{SERVICE}/ValidatePolicy")(b"\xff" * size, timeout=10)

    assert refused.value.code() == status


def assert_did_not_start(service: ServiceProcess) -> None:
    assert service.wait_exit(20) == 1, service.stderr()
    service.wait_until_all_gone()
    assert service.lines("worker_ready") == []
    assert "Traceback" not in service.stdout() + service.stderr()


@pytest.mark.parametrize(
    ("settings", "named", "value"),
    [
        ({"PORT": "70000"}, ("PORT",), "70000"),
        ({"PORT": ""}, ("PORT",), None),
        ({"WORKER_PROCESSES": "4711"}, ("WORKER_PROCESSES",), "4711"),
        ({"LOG_LEVEL": "planted-level"}, ("LOG_LEVEL",), "planted-level"),
        ({"HOST": "planted.example"}, ("HOST",), "planted.example"),
        # A documentation address: not loopback, and refused before anything binds to it.
        ({"HOST": "192.0.2.10"}, TLS_VARIABLES, "192.0.2.10"),
    ],
    ids=["port", "no-port", "workers", "log-level", "host", "non-loopback-without-tls"],
)
def test_does_not_start_with_a_bad_setting(
    tmp_path: Path, settings: dict[str, str], named: tuple[str, ...], value: str | None
) -> None:
    with service_process(tmp_path, settings) as service:
        assert_did_not_start(service)

        for variable in named:
            assert variable in service.stderr()
        assert value is None or value not in service.stdout() + service.stderr()


@dataclass(frozen=True)
class Certificates:
    authority: Identity
    server: Identity
    client: Identity
    stranger: Identity

    def server_settings(self) -> dict[str, str]:
        return {
            "TLS_CERTIFICATE_FILE": str(self.server.certificate),
            "TLS_PRIVATE_KEY_FILE": str(self.server.private_key),
            "TLS_CLIENT_CA_FILE": str(self.authority.certificate),
        }

    def credentials(self, client: Identity | None) -> grpc.ChannelCredentials:
        return grpc.ssl_channel_credentials(
            root_certificates=self.authority.certificate.read_bytes(),
            private_key=client.private_key.read_bytes() if client else None,
            certificate_chain=client.certificate.read_bytes() if client else None,
        )


@pytest.fixture(scope="module")
def certificates(tmp_path_factory: pytest.TempPathFactory) -> Certificates:
    folder = tmp_path_factory.mktemp("certificates")
    authority = make_authority(folder, "authority")
    stranger_authority = make_authority(folder, "stranger-authority")
    return Certificates(
        authority=authority,
        server=make_identity(folder, "server", authority),
        client=make_identity(folder, "client", authority),
        stranger=make_identity(folder, "stranger", stranger_authority),
    )


@pytest.fixture(scope="module")
def tls_service(
    tmp_path_factory: pytest.TempPathFactory, certificates: Certificates
) -> Iterator[ServiceProcess]:
    folder = tmp_path_factory.mktemp("tls")
    with service_process(folder, certificates.server_settings()) as service:
        service.wait_until_ready()
        yield service


def test_answers_a_client_with_a_certificate_of_the_client_authority(
    tls_service: ServiceProcess, certificates: Certificates
) -> None:
    credentials = certificates.credentials(certificates.client)

    assert health_code(tls_service.port, credentials) == grpc.StatusCode.OK


@pytest.mark.parametrize("client", ["no-certificate", "another-authority", "plain-text"])
def test_refuses_a_client_without_the_right_certificate(
    tls_service: ServiceProcess, certificates: Certificates, client: str
) -> None:
    credentials = {
        "no-certificate": certificates.credentials(None),
        "another-authority": certificates.credentials(certificates.stranger),
        "plain-text": None,
    }[client]

    assert health_code(tls_service.port, credentials) == grpc.StatusCode.UNAVAILABLE


@pytest.mark.parametrize(
    ("variable", "problem"),
    list(zip(TLS_VARIABLES, ["empty", "missing", "empty"], strict=True)),
)
def test_does_not_start_with_a_missing_or_empty_tls_file(
    tmp_path: Path, certificates: Certificates, variable: str, problem: str
) -> None:
    path = tmp_path / "planted-file"
    if problem == "empty":
        path.touch()
    settings = certificates.server_settings() | {variable: str(path)}

    with service_process(tmp_path, settings) as service:
        assert_did_not_start(service)

        assert variable in service.stderr()
        assert "planted-file" not in service.stdout() + service.stderr()


def assert_workers_could_not_start(service: ServiceProcess) -> None:
    assert_did_not_start(service)
    failed = service.lines("worker_failed")
    assert failed, service.stdout() + service.stderr()
    assert all(str(line["error"]).isidentifier() for line in failed)


def test_stops_instead_of_restarting_forever_when_the_port_is_taken(tmp_path: Path) -> None:
    # No SO_REUSEPORT, so no worker can share the port with this socket.
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        taken.listen()
        port = taken.getsockname()[1]
        with service_process(tmp_path, {"PORT": str(port)}, workers=2) as service:
            assert_workers_could_not_start(service)


def test_stops_when_a_tls_file_holds_junk(tmp_path: Path, certificates: Certificates) -> None:
    junk = tmp_path / "junk"
    junk.write_text("planted-junk")
    settings = certificates.server_settings() | {"TLS_CERTIFICATE_FILE": str(junk)}

    with service_process(tmp_path, settings) as service:
        assert_workers_could_not_start(service)

        assert "planted-junk" not in service.stdout() + service.stderr()


def codes_of_new_connections(port: int, count: int, timeout: float) -> list[grpc.StatusCode]:
    """One health check on each of `count` connections, all at the same time."""
    channels = [open_channel(port) for _ in range(count)]
    try:
        request = health_pb2.HealthCheckRequest().SerializeToString()
        calls = [
            unary(channel, HEALTH_CHECK).future(request, timeout=timeout) for channel in channels
        ]
        return [call.code() for call in calls]
    finally:
        for channel in channels:
            channel.close()


def test_a_stuck_worker_is_restarted_and_the_others_keep_answering(tmp_path: Path) -> None:
    with service_process(tmp_path, workers=2) as service:
        service.wait_until_ready()
        stuck = service.worker_pids()[0]
        os.kill(stuck, signal.SIGSTOP)

        # A connection can land on the stopped worker, so only some must be answered.
        meanwhile = codes_of_new_connections(service.port, 12, timeout=0.5)

        assert grpc.StatusCode.OK in meanwhile
        assert service.wait_for("worker_stuck")[0]["worker"] == stuck
        service.wait_for("worker_ready", 3, timeout=20)
        assert service.worker_pids()[2] not in service.worker_pids()[:2]
        until(lambda: not is_running(stuck), "the stuck worker is gone")
        after = codes_of_new_connections(service.port, 8, timeout=5)
        assert after == [grpc.StatusCode.OK] * 8


def test_a_dead_worker_is_replaced(tmp_path: Path) -> None:
    with service_process(tmp_path, workers=2) as service:
        service.wait_until_ready()
        dead = service.worker_pids()[0]

        os.kill(dead, signal.SIGKILL)

        assert service.wait_for("worker_exited")[0]["worker"] == dead
        service.wait_for("worker_ready", 3, timeout=20)
        assert service.worker_pids()[2] not in service.worker_pids()[:2]
        after = codes_of_new_connections(service.port, 8, timeout=5)
        assert after == [grpc.StatusCode.OK] * 8


def test_a_replacement_that_cannot_start_is_tried_again_after_a_pause(
    tmp_path: Path, certificates: Certificates
) -> None:
    certificate = tmp_path / "server-copy"
    content = certificates.server.certificate.read_bytes()
    certificate.write_bytes(content)
    settings = certificates.server_settings() | {"TLS_CERTIFICATE_FILE": str(certificate)}

    with service_process(tmp_path, settings) as service:
        service.wait_until_ready()
        certificate.unlink()
        os.kill(service.worker_pids()[0], signal.SIGKILL)
        service.wait_for("worker_failed")
        certificate.write_bytes(content)

        service.wait_for("worker_ready", 2, timeout=20)

        assert len(service.lines("worker_failed")) == 1


def test_workers_stop_when_the_parent_is_killed(tmp_path: Path) -> None:
    with service_process(tmp_path, workers=2) as service:
        service.wait_until_ready()

        service.send_signal(signal.SIGKILL)

        service.wait_until_all_gone(timeout=5)


def slow_request() -> proto.ValidatePolicyRequest:
    """500 valid rules that take about a second to check."""
    terms = " || ".join(f'args.a == "{number}"' for number in range(6))
    rules = [
        policy_rule(key=f"rule-{number:03}", expression=f"has(args.a) && ({terms})")
        for number in range(500)
    ]
    return validate_request(*rules)


def watch_health(channel: grpc.Channel) -> "grpc._CallIterator[bytes]":
    watch: grpc.UnaryStreamMultiCallable[bytes, bytes] = channel.unary_stream(HEALTH_WATCH)
    request = health_pb2.HealthCheckRequest(service=SERVICE).SerializeToString()
    return watch(request, timeout=20)


def next_status(answers: "grpc._CallIterator[bytes]") -> int:
    return health_pb2.HealthCheckResponse.FromString(next(answers)).status


@pytest.mark.parametrize(
    ("number", "leaves_the_watch_open"),
    [(signal.SIGTERM, True), (signal.SIGINT, False)],
    ids=["sigterm", "sigint"],
)
def test_a_stop_signal_finishes_open_calls_and_refuses_new_ones(
    tmp_path: Path, number: signal.Signals, leaves_the_watch_open: bool
) -> None:
    message = slow_request()

    with service_process(tmp_path, workers=2) as service:
        service.wait_until_ready()
        with open_channel(service.port) as channel:
            watch = watch_health(channel)
            assert next_status(watch) == SERVING
            open_call = unary(channel, f"/{SERVICE}/ValidatePolicy").future(
                message.SerializeToString(), metadata=metadata_for(message), timeout=15
            )
            # The call has to reach its worker before the signal does.
            time.sleep(0.2)
            assert not open_call.done()

            service.send_signal(number)

            assert service.wait_for("stopping")[0]["signal"] == number.name
            assert next_status(watch) == NOT_SERVING
            until(
                lambda: health_code(service.port, timeout=1) == grpc.StatusCode.UNAVAILABLE,
                "new calls are refused",
                timeout=5,
            )
            assert not open_call.done()
            answer = proto.ValidatePolicyResponse.FromString(open_call.result(timeout=10))
            assert answer.valid
            # A stream that stays open is an open call too: it gets 5 s, not longer.
            if not leaves_the_watch_open:
                watch.cancel()

            assert service.wait_exit(10) == 0, service.stderr()

        service.wait_until_all_gone()
        assert [line["status"] for line in service.lines("call_done")] == ["OK"]
        assert len(service.lines("stopped")) == 1
        assert "Traceback" not in service.stderr()
