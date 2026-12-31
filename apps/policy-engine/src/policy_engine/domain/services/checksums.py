ZERO = ord("0")
# Every second digit is doubled, and a result over 9 becomes the sum of its digits.
LUHN_DOUBLED = str.maketrans("0123456789", "0246813579")

# The multiplication and permutation tables of the Verhoeff check.
VERHOEFF_PRODUCT = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 2, 3, 4, 0, 6, 7, 8, 9, 5),
    (2, 3, 4, 0, 1, 7, 8, 9, 5, 6),
    (3, 4, 0, 1, 2, 8, 9, 5, 6, 7),
    (4, 0, 1, 2, 3, 9, 5, 6, 7, 8),
    (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
    (6, 5, 9, 8, 7, 1, 0, 4, 3, 2),
    (7, 6, 5, 9, 8, 2, 1, 0, 4, 3),
    (8, 7, 6, 5, 9, 3, 2, 1, 0, 4),
    (9, 8, 7, 6, 5, 4, 3, 2, 1, 0),
)
VERHOEFF_PERMUTATION = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 5, 7, 6, 2, 8, 3, 0, 9, 4),
    (5, 8, 0, 3, 7, 9, 6, 1, 4, 2),
    (8, 9, 1, 6, 0, 4, 3, 5, 2, 7),
    (9, 4, 5, 3, 1, 2, 6, 8, 7, 0),
    (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
    (2, 7, 9, 3, 8, 0, 6, 4, 1, 5),
    (7, 0, 4, 6, 9, 1, 3, 2, 5, 8),
)
IBAN_LETTER_VALUES = {ord("A") + index: str(10 + index) for index in range(26)}


def passes_luhn(digits: str) -> bool:
    """The check digit of payment cards."""
    weighted = digits[-1::-2] + digits[-2::-2].translate(LUHN_DOUBLED)
    return (sum(weighted.encode("ascii")) - ZERO * len(weighted)) % 10 == 0


def passes_verhoeff(digits: str) -> bool:
    """The check digit of Aadhaar numbers."""
    check = 0
    for position, digit in enumerate(reversed(digits)):
        check = VERHOEFF_PRODUCT[check][VERHOEFF_PERMUTATION[position % 8][int(digit)]]
    return check == 0


def passes_mod_97(iban: str) -> bool:
    """The check digits of an IBAN without spaces, in upper case."""
    return int((iban[4:] + iban[:4]).translate(IBAN_LETTER_VALUES)) % 97 == 1
