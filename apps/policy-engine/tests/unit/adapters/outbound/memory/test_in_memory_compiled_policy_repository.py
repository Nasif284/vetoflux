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


def policy(number: int, workspace_id: str = WORKSPACE_A) -> CompiledPolicy:
    return CompiledPolicy(
        workspace_id=workspace_id,
        policy_version_id="22222222-2222-4222-8222-222222222222",
        policy_version_no=number,
        bundle_hash=BundleHash.of(str(number).encode()),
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
