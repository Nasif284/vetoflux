from dataclasses import FrozenInstanceError
from pathlib import Path

import pytest

from policy_engine.adapters.outbound.config.policy_engine_config import ConfigError, TlsFiles
from policy_engine.adapters.outbound.config.tls_files import TlsMaterial, read_tls_files

CONTENT = (b"planted-certificate", b"planted-private-key", b"planted-client-ca")
VARIABLES = ("TLS_CERTIFICATE_FILE", "TLS_PRIVATE_KEY_FILE", "TLS_CLIENT_CA_FILE")
NAMES = ("planted-first", "planted-second", "planted-third")


def written(folder: Path) -> list[Path]:
    paths = [folder / name for name in NAMES]
    for path, content in zip(paths, CONTENT, strict=True):
        path.write_bytes(content)
    return paths


def tls_files(paths: list[Path]) -> TlsFiles:
    certificate, private_key, client_ca = (str(path) for path in paths)
    return TlsFiles(certificate=certificate, private_key=private_key, client_ca=client_ca)


def break_file(path: Path, problem: str) -> None:
    path.unlink()
    match problem:
        case "empty":
            path.touch()
        case "folder":
            path.mkdir()
        case "unreadable":
            # A link to itself cannot be read, even by root.
            path.symlink_to(path)


def refusal(files: TlsFiles) -> ConfigError:
    with pytest.raises(ConfigError) as refused:
        read_tls_files(files)
    return refused.value


def assert_quotes_nothing(error: ConfigError) -> None:
    assert "planted" not in f"{error} {error!r} {error.problems}"
    assert (error.__context__, error.__cause__) == (None, None)


def test_reads_the_three_files_as_bytes(tmp_path: Path) -> None:
    material = read_tls_files(tls_files(written(tmp_path)))

    assert material == TlsMaterial(
        certificate=CONTENT[0], private_key=CONTENT[1], client_ca=CONTENT[2]
    )


def test_the_private_key_is_not_in_repr(tmp_path: Path) -> None:
    material = read_tls_files(tls_files(written(tmp_path)))

    assert "planted-private-key" not in f"{material!r} {material}"


def test_the_material_cannot_be_changed(tmp_path: Path) -> None:
    material = read_tls_files(tls_files(written(tmp_path)))

    for name in ("certificate", "private_key", "client_ca"):
        with pytest.raises(FrozenInstanceError):
            setattr(material, name, b"other")


@pytest.mark.parametrize("problem", ["missing", "empty", "folder", "unreadable"])
@pytest.mark.parametrize("bad", [0, 1, 2], ids=VARIABLES)
def test_names_the_variable_of_a_file_it_cannot_use(tmp_path: Path, bad: int, problem: str) -> None:
    paths = written(tmp_path)
    break_file(paths[bad], problem)

    error = refusal(tls_files(paths))

    assert [variable for variable, _ in error.problems] == [VARIABLES[bad]]
    assert VARIABLES[bad] in str(error)
    assert_quotes_nothing(error)


def test_names_every_bad_file_at_once(tmp_path: Path) -> None:
    paths = written(tmp_path)
    for path, problem in zip(paths, ["missing", "empty", "folder"], strict=True):
        break_file(path, problem)

    error = refusal(tls_files(paths))

    assert [variable for variable, _ in error.problems] == list(VARIABLES)
    assert_quotes_nothing(error)
