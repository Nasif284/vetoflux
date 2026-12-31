import pytest

from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.value_objects.bundle_hash import BundleHash


@pytest.mark.parametrize("length", [0, 31, 33, 64], ids=["empty", "short", "long", "hex-length"])
def test_refuses_a_hash_that_is_not_32_bytes(length: int) -> None:
    with pytest.raises(DomainError) as caught:
        BundleHash(b"a" * length)

    assert caught.value.code == ErrorCode.VALIDATION_FAILED


def test_holds_32_bytes() -> None:
    assert BundleHash(b"a" * 32).value == b"a" * 32


def test_of_is_the_sha_256_of_the_data() -> None:
    digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"

    assert BundleHash.of(b"abc") == BundleHash(bytes.fromhex(digest))
