from collections.abc import Callable

import pytest

from policy_engine.domain.services.checksums import passes_luhn, passes_mod_97, passes_verhoeff

Check = Callable[[str], bool]

LUHN_VALUES = [
    "4111111111111111",
    "5555555555554444",
    "378282246310005",
    "36227206271667",
    "6011111111111117",
    "4222222222222",
    "79927398713",
]


def with_verhoeff_digit(prefix: str) -> str:
    valid = [prefix + str(last) for last in range(10) if passes_verhoeff(prefix + str(last))]
    assert len(valid) == 1
    return valid[0]


VERHOEFF_PREFIXES = ["236", "12345", "142857", "23456789012", "98765432109"]
IBAN_VALUES = [
    "GB82WEST12345698765432",
    "DE89370400440532013000",
    "FR1420041010050500013M02606",
    "NL91ABNA0417164300",
]


def single_digit_changes(value: str) -> list[str]:
    return [
        value[:position] + digit + value[position + 1 :]
        for position, old in enumerate(value)
        if old.isdigit()
        for digit in "0123456789"
        if digit != old
    ]


def neighbour_swaps(value: str) -> list[str]:
    return [
        value[:i] + value[i + 1] + value[i] + value[i + 2 :]
        for i in range(len(value) - 1)
        if value[i] != value[i + 1]
    ]


def accepted(check: Check, values: list[str]) -> list[str]:
    assert values
    return [value for value in values if check(value)]


@pytest.mark.parametrize("value", LUHN_VALUES)
def test_luhn_refuses_every_single_digit_change(value: str) -> None:
    assert accepted(passes_luhn, single_digit_changes(value)) == []


@pytest.mark.parametrize("prefix", VERHOEFF_PREFIXES)
def test_verhoeff_refuses_every_single_digit_change(prefix: str) -> None:
    assert accepted(passes_verhoeff, single_digit_changes(with_verhoeff_digit(prefix))) == []


@pytest.mark.parametrize("prefix", VERHOEFF_PREFIXES)
def test_verhoeff_refuses_every_swap_of_two_different_neighbours(prefix: str) -> None:
    assert accepted(passes_verhoeff, neighbour_swaps(with_verhoeff_digit(prefix))) == []


@pytest.mark.parametrize("iban", IBAN_VALUES)
def test_mod_97_refuses_every_single_digit_change(iban: str) -> None:
    assert accepted(passes_mod_97, single_digit_changes(iban)) == []


@pytest.mark.parametrize("value", LUHN_VALUES)
def test_luhn_accepts_known_values(value: str) -> None:
    assert passes_luhn(value)


@pytest.mark.parametrize("value", ["2363", "123451", "1428570"])
def test_verhoeff_accepts_published_examples(value: str) -> None:
    assert passes_verhoeff(value)


@pytest.mark.parametrize("iban", IBAN_VALUES)
def test_mod_97_accepts_known_values(iban: str) -> None:
    assert passes_mod_97(iban)
