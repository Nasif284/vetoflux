import unicodedata
from dataclasses import dataclass

DROPPED_CATEGORIES = frozenset({"Cf", "Mn", "Me"})
MINUS_SIGN = "\u2212"


class _PlainCharacters(dict[int, str]):
    # str.translate asks for each character; the answer is kept for the next text.
    def __missing__(self, code_point: int) -> str:
        plain = _plain(chr(code_point))
        self[code_point] = plain
        return plain


def _plain(character: str) -> str:
    category = unicodedata.category(character)
    if category in DROPPED_CATEGORIES:
        return ""
    if category == "Nd":
        return str(unicodedata.decimal(character))
    if category == "Pd" or character == MINUS_SIGN:
        return "-"
    compatible = unicodedata.normalize("NFKC", character)
    return compatible if len(compatible) == 1 and compatible.isascii() else character


_PLAIN_CHARACTERS = _PlainCharacters()


@dataclass(frozen=True)
class ScanView:
    """A text as the patterns read it: hidden characters gone, digits and dashes in ASCII."""

    text: str
    # The place of each character in the original text; None when no character was dropped.
    positions: list[int] | None

    @classmethod
    def of(cls, original: str) -> "ScanView":
        if original.isascii():
            return cls(original, None)
        text = original.translate(_PLAIN_CHARACTERS)
        if len(text) == len(original):
            return cls(text, None)
        # Every character is in the table now, because translate has just read it.
        positions = [
            index for index, character in enumerate(original) if _PLAIN_CHARACTERS[ord(character)]
        ]
        return cls(text, positions)

    def original_range(self, start: int, end: int) -> tuple[int, int]:
        if self.positions is None or start == end:
            return start, end
        return self.positions[start], self.positions[end - 1] + 1
