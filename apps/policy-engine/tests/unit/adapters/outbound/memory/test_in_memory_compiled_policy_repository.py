import pytest

from policy_engine.adapters.outbound.memory.in_memory_compiled_policy_repository import (
    InMemoryCompiledPolicyRepository,
)
from policy_engine.application.ports.repositories.compiled_policy_repository import (
    CompiledPolicyRepository,
)
from policy_engine.domain.entities.compiled_policy import CompiledPolicy
from policy_engine.domain.value_objects.bundle_hash import BundleHash

WORKSPACE_A = "11111111-1111-4111-8111-111111111111"
WORKSPACE_B = "33333333-3333-4333-8333-333333333333"


def policy(number: int, workspace_id: str = WORKSPACE_A, *, size: int = 1) -> CompiledPolicy:
    return CompiledPolicy(
        workspace_id=workspace_id,
        policy_version_id="22222222-2222-4222-8222-222222222222",
        policy_version_no=number,
        bundle_hash=BundleHash.of(str(number).encode()),
        bundle_bytes=size,
        rules=(),
    )


def holds(repository: CompiledPolicyRepository, wanted: CompiledPolicy) -> bool:
    return repository.get(wanted.workspace_id, wanted.bundle_hash) == wanted


def test_never_gives_the_policy_of_another_workspace_with_the_same_hash() -> None:
    repository = InMemoryCompiledPolicyRepository()
    repository.put(policy(1, WORKSPACE_A))

    assert repository.get(WORKSPACE_B, policy(1).bundle_hash) is None


def test_keeps_two_workspaces_with_the_same_hash_apart() -> None:
    repository = InMemoryCompiledPolicyRepository()
    repository.put(policy(1, WORKSPACE_A))
    repository.put(policy(1, WORKSPACE_B))

    assert holds(repository, policy(1, WORKSPACE_A))
    assert holds(repository, policy(1, WORKSPACE_B))


def test_gives_nothing_for_an_unknown_hash_or_an_empty_memory() -> None:
    repository = InMemoryCompiledPolicyRepository()
    assert repository.get(WORKSPACE_A, policy(1).bundle_hash) is None

    repository.put(policy(1))

    assert repository.get(WORKSPACE_A, policy(2).bundle_hash) is None
    assert holds(repository, policy(1))


def test_drops_the_least_recently_put_one_over_the_limit() -> None:
    repository = InMemoryCompiledPolicyRepository(max_policies=2)
    for number in (1, 2, 3):
        repository.put(policy(number))

    assert [holds(repository, policy(number)) for number in (1, 2, 3)] == [False, True, True]


def test_a_get_counts_as_use() -> None:
    repository = InMemoryCompiledPolicyRepository(max_policies=2)
    repository.put(policy(1))
    repository.put(policy(2))
    repository.get(WORKSPACE_A, policy(1).bundle_hash)
    repository.put(policy(3))

    assert [holds(repository, policy(number)) for number in (1, 2, 3)] == [True, False, True]


def test_a_put_of_a_known_one_counts_as_use_and_pushes_no_other_out() -> None:
    repository = InMemoryCompiledPolicyRepository(max_policies=2)
    repository.put(policy(1))
    repository.put(policy(2))
    repository.put(policy(1))
    repository.put(policy(1))
    repository.put(policy(3))

    assert [holds(repository, policy(number)) for number in (1, 2, 3)] == [True, False, True]


def test_the_limit_is_for_all_workspaces_together() -> None:
    repository = InMemoryCompiledPolicyRepository(max_policies=1)
    repository.put(policy(1, WORKSPACE_A))
    repository.put(policy(1, WORKSPACE_B))

    assert not holds(repository, policy(1, WORKSPACE_A))
    assert holds(repository, policy(1, WORKSPACE_B))


def test_holds_200_policies_when_no_limit_is_given() -> None:
    repository = InMemoryCompiledPolicyRepository()
    for number in range(200):
        repository.put(policy(number))
    assert all(holds(repository, policy(number)) for number in range(200))

    repository.put(policy(200))

    assert not holds(repository, policy(0))
    assert holds(repository, policy(1))


def held(repository: CompiledPolicyRepository, *numbers: int) -> list[int]:
    """Looks in the order given, so it also changes which one was used last."""
    hashes = {number: policy(number).bundle_hash for number in numbers}
    return [n for n, found in hashes.items() if repository.get(WORKSPACE_A, found)]


def memory_of(max_bundle_bytes: int, *sizes: int) -> InMemoryCompiledPolicyRepository:
    """Holds policy 1, 2 and so on, with these bundle sizes."""
    repository = InMemoryCompiledPolicyRepository(max_bundle_bytes=max_bundle_bytes)
    for number, size in enumerate(sizes, start=1):
        repository.put(policy(number, size=size))
    return repository


def test_drops_the_least_recently_put_one_when_the_bytes_are_over_the_limit() -> None:
    repository = memory_of(100, 40, 40, 40)

    assert held(repository, 1, 2, 3) == [2, 3]


def test_keeps_policies_that_fill_the_byte_limit_exactly() -> None:
    repository = memory_of(100, 60, 40)

    assert held(repository, 1, 2) == [1, 2]


def test_one_large_policy_pushes_out_several_small_ones() -> None:
    repository = memory_of(100, 20, 20, 20, 75)

    assert held(repository, 1, 2, 3, 4) == [3, 4]


def test_a_get_counts_as_use_under_the_byte_limit() -> None:
    repository = memory_of(100, 40, 40)
    repository.get(WORKSPACE_A, policy(1).bundle_hash)
    repository.put(policy(3, size=40))

    assert held(repository, 1, 2, 3) == [1, 3]


@pytest.mark.parametrize(("first", "again"), [(60, 60), (60, 20)], ids=["same", "smaller"])
def test_a_put_of_a_known_one_does_not_count_its_bytes_twice(first: int, again: int) -> None:
    repository = memory_of(100, first)
    repository.put(policy(1, size=again))
    repository.put(policy(2, size=100 - again))

    assert held(repository, 1, 2) == [1, 2]


def test_a_known_one_that_grows_counts_with_its_new_size() -> None:
    repository = memory_of(100, 20, 40)
    repository.put(policy(1, size=70))

    assert held(repository, 1, 2) == [1]

    repository.put(policy(3, size=30))

    assert held(repository, 1, 3) == [1, 3]


def test_a_policy_pushed_out_for_its_bytes_gives_them_back() -> None:
    repository = memory_of(100, *[60] * 10)
    repository.put(policy(11, size=40))

    assert held(repository, 9, 10, 11) == [10, 11]


def test_a_policy_pushed_out_for_the_count_gives_its_bytes_back() -> None:
    repository = InMemoryCompiledPolicyRepository(max_policies=2, max_bundle_bytes=100)
    for number, size in enumerate([50, 10, 10, 85], start=1):
        repository.put(policy(number, size=size))

    assert held(repository, 1, 2, 3, 4) == [3, 4]


def test_keeps_the_new_policy_that_fills_the_byte_limit_alone() -> None:
    repository = memory_of(100, 10, 100)

    assert held(repository, 1, 2) == [2]


def test_the_byte_limit_is_for_all_workspaces_together() -> None:
    repository = memory_of(100, 60)
    repository.put(policy(1, WORKSPACE_B, size=60))

    assert not holds(repository, policy(1, WORKSPACE_A, size=60))
    assert holds(repository, policy(1, WORKSPACE_B, size=60))


def test_holds_4_mib_of_bundles_when_no_limit_is_given() -> None:
    size = 256 * 1024
    repository = InMemoryCompiledPolicyRepository()
    for number in range(16):
        repository.put(policy(number, size=size))
    assert held(repository, *range(16)) == list(range(16))

    repository.put(policy(16, size=1))

    assert held(repository, *range(17)) == list(range(1, 17))
