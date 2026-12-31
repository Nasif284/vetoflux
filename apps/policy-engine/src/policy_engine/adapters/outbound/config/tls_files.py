from dataclasses import dataclass, field
from pathlib import Path

from policy_engine.adapters.outbound.config.policy_engine_config import (
    TLS_VARIABLES,
    ConfigError,
    TlsFiles,
)

UNREADABLE = "must name a file that can be read and is not empty"


@dataclass(frozen=True)
class TlsMaterial:
    certificate: bytes
    private_key: bytes = field(repr=False)
    client_ca: bytes


def read_tls_files(files: TlsFiles) -> TlsMaterial:
    """Raises ConfigError. Names the variables, never a path or what a file holds."""
    contents = [_read(path) for path in (files.certificate, files.private_key, files.client_ca)]
    unreadable = [
        (variable, UNREADABLE)
        for variable, content in zip(TLS_VARIABLES, contents, strict=True)
        if not content
    ]
    if unreadable:
        raise ConfigError(unreadable)
    certificate, private_key, client_ca = contents
    return TlsMaterial(certificate=certificate, private_key=private_key, client_ca=client_ca)


def _read(path: str) -> bytes:
    try:
        return Path(path).read_bytes()
    except (OSError, ValueError):
        return b""
