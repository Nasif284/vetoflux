import os
from collections.abc import Mapping
from ipaddress import IPv4Address

import pytest

from policy_engine.adapters.outbound.config.policy_engine_config import (
    ConfigError,
    TlsFiles,
    load_policy_engine_config,
)

ANY_ADDRESS = str(IPv4Address(0))
LOCAL = {"HOST": "127.0.0.1", "PORT": "50051"}
OPEN = {"HOST": ANY_ADDRESS, "PORT": "50051"}
CERTIFICATE = "TLS_CERTIFICATE_FILE"
PRIVATE_KEY = "TLS_PRIVATE_KEY_FILE"
CLIENT_CA = "TLS_CLIENT_CA_FILE"
TLS = {CERTIFICATE: "/tls/server.crt", PRIVATE_KEY: "/tls/server.key", CLIENT_CA: "/tls/ca.crt"}
ALL_TLS = [CERTIFICATE, PRIVATE_KEY, CLIENT_CA]
LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "127.5.6.7", "::1", "0:0:0:0:0:0:0:1"]
OPEN_HOSTS = [ANY_ADDRESS, "::", "10.0.0.5", "128.0.0.1", "2001:db8::1"]
NOT_NUMBERS = {
    "underscore": "1_0",
    "space-before": " 5",
    "space-after": "5 ",
    "newline": "5\n",
    "decimal": "5.0",
    "plus": "+5",
    "minus": "-5",
    "hex": "0x10",
    "arabic-digit": "\u0665",
    "full-width-digit": "\uff15",
    "superscript": "\u00b2",
    "word": "PLANTED",
    "zero": "0",
    "huge": "9" * 5000,
}


def refused(env: Mapping[str, str]) -> list[str]:
    """The variables named. Also checks that the error names rules and never a value."""
    with pytest.raises(ConfigError) as caught:
        load_policy_engine_config(env)
    error = caught.value
    for variable, rule in error.problems:
        assert rule
        assert variable in str(error)
        assert rule in str(error)
    assert "PLANTED" not in f"{error}{error!r}{vars(error)}"
    assert error.__context__ is None
    return sorted(variable for variable, _ in error.problems)


@pytest.mark.parametrize("name", ["HOST", "PORT"])
@pytest.mark.parametrize("value", [None, ""], ids=["missing", "empty"])
def test_refuses_to_load_without_a_required_variable(name: str, value: str | None) -> None:
    env = {key: given for key, given in LOCAL.items() if key != name}
    if value is not None:
        env[name] = value

    assert refused(env) == [name]


@pytest.mark.parametrize(
    "host",
    [
        "unix:/tmp/PLANTED",
        "PLANTED.example.com",
        "127.0.0.1,0.0.0.0",
        "127.0.0.1:50051",
        "[::1]",
        " 127.0.0.1",
        "127.1",
        "999.0.0.1",
        "ipv4:127.0.0.1",
    ],
    ids=["unix", "name", "list", "with-port", "brackets", "space", "short", "range", "scheme"],
)
def test_refuses_a_host_that_is_not_localhost_or_an_address(host: str) -> None:
    assert refused({**LOCAL, **TLS, "HOST": host}) == ["HOST"]


@pytest.mark.parametrize(
    "port", [*NOT_NUMBERS.values(), "65536"], ids=[*NOT_NUMBERS, "over-the-top"]
)
def test_refuses_a_port_that_is_not_1_to_65535_in_ascii_digits(port: str) -> None:
    assert refused({**LOCAL, "PORT": port}) == ["PORT"]


@pytest.mark.parametrize("count", [*NOT_NUMBERS.values(), "65"], ids=[*NOT_NUMBERS, "over-the-top"])
def test_refuses_a_worker_count_that_is_not_1_to_64_in_ascii_digits(count: str) -> None:
    assert refused({**LOCAL, "WORKER_PROCESSES": count}) == ["WORKER_PROCESSES"]


@pytest.mark.parametrize(
    "level",
    ["PLANTED", "INFO", "warning", "critical", " info"],
    ids=["word", "upper", "warning", "critical", "space"],
)
def test_refuses_an_unknown_log_level(level: str) -> None:
    assert refused({**LOCAL, "LOG_LEVEL": level}) == ["LOG_LEVEL"]


def test_reports_every_bad_field_at_once() -> None:
    env = {
        "HOST": "PLANTED",
        "PORT": "PLANTED",
        "LOG_LEVEL": "PLANTED",
        "WORKER_PROCESSES": "PLANTED",
    }

    assert refused(env) == ["HOST", "LOG_LEVEL", "PORT", "WORKER_PROCESSES"]


def test_names_both_required_variables_when_there_is_nothing() -> None:
    assert refused({}) == ["HOST", "PORT"]


@pytest.mark.parametrize("host", OPEN_HOSTS)
def test_requires_all_three_tls_files_outside_loopback(host: str) -> None:
    assert refused({**OPEN, "HOST": host}) == sorted(ALL_TLS)


@pytest.mark.parametrize("host", [*LOOPBACK_HOSTS[:2], ANY_ADDRESS])
@pytest.mark.parametrize("missing", ALL_TLS)
def test_refuses_two_of_the_three_tls_files(host: str, missing: str) -> None:
    env = {**OPEN, "HOST": host, **TLS, missing: ""}

    assert refused(env) == [missing]


@pytest.mark.parametrize("host", ["localhost", "10.0.0.5"])
@pytest.mark.parametrize("given", ALL_TLS)
def test_names_each_missing_tls_file_when_only_one_is_given(host: str, given: str) -> None:
    env = {**OPEN, "HOST": host, given: "/PLANTED/file"}

    assert refused(env) == sorted(name for name in ALL_TLS if name != given)


def test_reports_tls_problems_only_when_the_other_fields_are_fine() -> None:
    assert refused({**OPEN, "PORT": "PLANTED"}) == ["PORT"]


@pytest.mark.parametrize("host", LOOPBACK_HOSTS)
def test_runs_without_tls_on_loopback(host: str) -> None:
    config = load_policy_engine_config({**LOCAL, "HOST": host})

    assert (config.host, config.tls) == (host, None)


@pytest.mark.parametrize("host", [*LOOPBACK_HOSTS, *OPEN_HOSTS])
def test_takes_all_three_tls_files_on_any_host(host: str) -> None:
    config = load_policy_engine_config({**LOCAL, **TLS, "HOST": host})

    assert config.tls == TlsFiles(
        certificate="/tls/server.crt", private_key="/tls/server.key", client_ca="/tls/ca.crt"
    )


def test_empty_tls_variables_count_as_missing() -> None:
    config = load_policy_engine_config({**LOCAL, **dict.fromkeys(ALL_TLS, "")})

    assert config.tls is None


@pytest.mark.parametrize("port", [1, 65535])
def test_takes_the_lowest_and_highest_port(port: int) -> None:
    assert load_policy_engine_config({**LOCAL, "PORT": str(port)}).port == port


@pytest.mark.parametrize("level", ["fatal", "error", "warn", "info", "debug", "trace"])
def test_takes_every_log_level(level: str) -> None:
    assert load_policy_engine_config({**LOCAL, "LOG_LEVEL": level}).log_level == level


@pytest.mark.parametrize("count", [1, 64])
def test_takes_the_lowest_and_highest_worker_count(count: int) -> None:
    config = load_policy_engine_config({**LOCAL, "WORKER_PROCESSES": str(count)})

    assert config.worker_processes == count


@pytest.mark.parametrize(
    ("cpus", "workers"), [(8, 8), (64, 64), (200, 64), (None, 1)], ids=["8", "64", "200", "unknown"]
)
@pytest.mark.parametrize("given", [{}, {"WORKER_PROCESSES": ""}], ids=["missing", "empty"])
def test_starts_one_worker_per_cpu_by_default(
    monkeypatch: pytest.MonkeyPatch, cpus: int | None, workers: int, given: dict[str, str]
) -> None:
    monkeypatch.setattr(os, "cpu_count", lambda: cpus)

    assert load_policy_engine_config({**LOCAL, **given}).worker_processes == workers


@pytest.mark.parametrize("given", [{}, {"LOG_LEVEL": ""}], ids=["missing", "empty"])
def test_logs_at_info_by_default(given: dict[str, str]) -> None:
    assert load_policy_engine_config({**LOCAL, **given}).log_level == "info"


def test_ignores_other_variables() -> None:
    config = load_policy_engine_config({**LOCAL, "PATH": "/bin", "DATABASE_URL": "PLANTED"})

    assert (config.host, config.port) == ("127.0.0.1", 50051)
    assert "PLANTED" not in repr(config)


def test_cannot_be_changed_after_loading() -> None:
    config = load_policy_engine_config(LOCAL)
    name = "port"

    with pytest.raises((AttributeError, ValueError)):
        setattr(config, name, 1)

    assert config.port == 50051
