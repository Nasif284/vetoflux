"""Certificates made with the openssl program, for one test run only."""

import asyncio
from dataclasses import dataclass
from pathlib import Path

OPENSSL = "/usr/bin/openssl"


@dataclass(frozen=True)
class Identity:
    certificate: Path
    private_key: Path


def make_authority(folder: Path, name: str) -> Identity:
    return _make(folder, name, ())


def make_identity(folder: Path, name: str, authority: Identity) -> Identity:
    """For a server on 127.0.0.1, or for a client."""
    signed = (
        "-CA",
        str(authority.certificate),
        "-CAkey",
        str(authority.private_key),
        "-addext",
        "basicConstraints=critical,CA:FALSE",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
    )
    return _make(folder, name, signed)


def _make(folder: Path, name: str, extra: tuple[str, ...]) -> Identity:
    identity = Identity(folder / f"{name}-cert", folder / f"{name}-key")
    arguments = (
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-nodes",
        "-days",
        "1",
        "-subj",
        f"/CN={name}",
        "-keyout",
        str(identity.private_key),
        "-out",
        str(identity.certificate),
        *extra,
    )
    asyncio.run(_openssl(arguments))
    return identity


async def _openssl(arguments: tuple[str, ...]) -> None:
    process = await asyncio.create_subprocess_exec(
        OPENSSL, *arguments, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE
    )
    _, errors = await asyncio.wait_for(process.communicate(), 10)
    assert process.returncode == 0, errors.decode()
