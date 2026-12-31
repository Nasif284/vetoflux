import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from ipaddress import ip_address
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, ValidationError

MAX_WORKERS = 64
# int() alone also reads "1_0", " 5" and digits of other scripts.
WHOLE_NUMBER = re.compile(r"[0-9]{1,9}")
RULES = {
    "HOST": "must be localhost or an IP address",
    "PORT": "must be a whole number from 1 to 65535",
    "LOG_LEVEL": "must be one of: fatal, error, warn, info, debug, trace",
    "WORKER_PROCESSES": f"must be a whole number from 1 to {MAX_WORKERS}",
}
TLS_VARIABLES = ("TLS_CERTIFICATE_FILE", "TLS_PRIVATE_KEY_FILE", "TLS_CLIENT_CA_FILE")
TLS_RULE = "is required, unless HOST is a loopback address and no TLS variable is set"


class ConfigError(Exception):
    """Names each variable and its rule, never a value."""

    def __init__(self, problems: list[tuple[str, str]]) -> None:
        lines = [f"  {variable}: {rule}" for variable, rule in problems]
        super().__init__("\n".join(["Invalid configuration:", *lines]))
        self.problems = tuple(problems)


@dataclass(frozen=True)
class TlsFiles:
    certificate: str
    private_key: str
    # Only clients with a certificate from this authority may call.
    client_ca: str


@dataclass(frozen=True)
class PolicyEngineConfig:
    host: str
    port: int
    log_level: str
    worker_processes: int
    # None only on a loopback address.
    tls: TlsFiles | None


def _digits_only(value: str) -> str:
    if not WHOLE_NUMBER.fullmatch(value):
        raise ValueError
    return value


def _bind_address(value: str) -> str:
    if value != "localhost":
        ip_address(value)
    return value


def _default_workers() -> int:
    return min(os.cpu_count() or 1, MAX_WORKERS)


type WholeNumber = Annotated[int, BeforeValidator(_digits_only)]


class _Variables(BaseModel):
    model_config = ConfigDict(alias_generator=str.upper)

    host: Annotated[str, AfterValidator(_bind_address)]
    port: Annotated[WholeNumber, Field(ge=1, le=65_535)]
    log_level: Literal["fatal", "error", "warn", "info", "debug", "trace"] = "info"
    worker_processes: Annotated[WholeNumber, Field(ge=1, le=MAX_WORKERS)] = Field(
        default_factory=_default_workers
    )


def load_policy_engine_config(env: Mapping[str, str]) -> PolicyEngineConfig:
    """Raises ConfigError, so a process with a bad setting does not start."""
    given = {variable: value for variable, value in env.items() if value}
    variables, problems = _read(given)
    if variables is None:
        raise ConfigError(problems)
    return PolicyEngineConfig(
        host=variables.host,
        port=variables.port,
        log_level=variables.log_level,
        worker_processes=variables.worker_processes,
        tls=_tls(given, variables.host),
    )


def _read(given: dict[str, str]) -> tuple[_Variables | None, list[tuple[str, str]]]:
    try:
        return _Variables.model_validate(given), []
    except ValidationError as error:
        # Security: the caught error quotes the values, so only the names leave this function.
        found = {str(problem["loc"][0]): problem["type"] for problem in error.errors()}
    return None, [
        (variable, "is required" if kind == "missing" else RULES[variable])
        for variable, kind in found.items()
    ]


def _tls(given: dict[str, str], host: str) -> TlsFiles | None:
    missing = [variable for variable in TLS_VARIABLES if variable not in given]
    is_loopback = host == "localhost" or ip_address(host).is_loopback
    # Security: without TLS, anyone on the network could ask for verdicts and read the arguments.
    if is_loopback and len(missing) == len(TLS_VARIABLES):
        return None
    if missing:
        raise ConfigError([(variable, TLS_RULE) for variable in missing])
    certificate, private_key, client_ca = (given[variable] for variable in TLS_VARIABLES)
    return TlsFiles(certificate=certificate, private_key=private_key, client_ca=client_ca)
