from typing import Self


class MaskedText(str):
    """Behaves as the masked text. Only code that asks for `original` gets the real one."""

    __slots__ = ("original",)
    original: str

    def __new__(cls, masked: str, original: str) -> Self:
        text = super().__new__(cls, masked)
        text.original = original
        return text
