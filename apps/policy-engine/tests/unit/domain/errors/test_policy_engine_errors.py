from collections.abc import Callable
from pathlib import Path

import pytest

from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors

CATALOG = Path(__file__).parents[6] / "packages" / "errors" / "catalog.yaml"

FACTORIES: list[tuple[Callable[[], DomainError], ErrorCode]] = [
    (PolicyEngineErrors.validation_failed, ErrorCode.VALIDATION_FAILED),
    (PolicyEngineErrors.too_many_rules, ErrorCode.TOO_MANY_RULES),
    (PolicyEngineErrors.payload_too_large, ErrorCode.PAYLOAD_TOO_LARGE),
    (PolicyEngineErrors.policy_version_unknown, ErrorCode.POLICY_VERSION_UNKNOWN),
    (PolicyEngineErrors.time_budget_used_up, ErrorCode.DEPENDENCY_UNAVAILABLE),
]
IDS = [code.name for _, code in FACTORIES]


@pytest.mark.parametrize(("factory", "code"), FACTORIES, ids=IDS)
def test_factory_gives_its_code_and_shows_only_its_message(
    factory: Callable[[], DomainError], code: ErrorCode
) -> None:
    error = factory()

    assert isinstance(error, DomainError)
    assert error.code is code
    assert error.message
    assert str(error) == error.message


@pytest.mark.parametrize(("factory", "code"), FACTORIES, ids=IDS)
def test_the_same_code_always_has_the_same_message(
    factory: Callable[[], DomainError], code: ErrorCode
) -> None:
    first, second = factory(), factory()

    assert first is not second
    assert first.message == second.message


def test_the_codes_are_the_six_of_the_policy_engine() -> None:
    names = {
        "VALIDATION_FAILED",
        "TOO_MANY_RULES",
        "PAYLOAD_TOO_LARGE",
        "POLICY_VERSION_UNKNOWN",
        "DEPENDENCY_UNAVAILABLE",
        "INTERNAL",
    }

    assert {code.name: code.value for code in ErrorCode} == {name: f"VF_{name}" for name in names}


@pytest.mark.parametrize("code", list(ErrorCode), ids=lambda code: code.name)
def test_every_code_is_in_the_error_catalog(code: ErrorCode) -> None:
    lines = [line.strip() for line in CATALOG.read_text(encoding="utf-8").splitlines()]

    assert f"- code: {code.value}" in lines
