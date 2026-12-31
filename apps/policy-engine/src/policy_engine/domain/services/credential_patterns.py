import re
from collections.abc import Iterator

from policy_engine.domain.enums.detection_kind import DetectionKind
from policy_engine.domain.value_objects.detection import Span


def _starting_with(prefix: str, rest: str) -> re.Pattern[str]:
    # The check of the character before follows the prefix: a search for a fixed text is fast.
    return re.compile(f"{prefix}(?<![A-Za-z0-9]{prefix}){rest}")


TOKEN_PATTERNS = (
    *(_starting_with(prefix, r"[A-Za-z0-9_-]{43}") for prefix in ("vf_live_", "vf_test_")),
    _starting_with("sk-", r"[A-Za-z0-9_-]{20,8192}+"),
    *(_starting_with(prefix, r"[A-Za-z0-9]{16,8192}+") for prefix in ("sk_live_", "rk_live_")),
    *(_starting_with(prefix, r"[A-Z0-9]{16}(?![A-Za-z0-9])") for prefix in ("AKIA", "ASIA")),
    *(_starting_with(f"gh{letter}_", r"[A-Za-z0-9]{36,8192}+") for letter in "pousr"),
    *(_starting_with(f"xox{letter}-", r"[A-Za-z0-9-]{10,8192}+") for letter in "abprs"),
    # Security: a start only after another character, or "eyJ-eyJ-..." would take quadratic time.
    re.compile(
        r"eyJ(?<![A-Za-z0-9_-]eyJ)[A-Za-z0-9_-]{5,8192}+\."
        r"[A-Za-z0-9_-]{5,8192}+\.[A-Za-z0-9_-]{0,8192}+"
    ),
)
PRIVATE_KEY_START = re.compile(r"-----BEGIN [A-Z ]{0,30}PRIVATE KEY[A-Z ]{0,10}-----")
PRIVATE_KEY_END = re.compile(r"-----END [A-Z ]{0,50}-----")


def find_credentials(text: str) -> Iterator[Span]:
    """Keys and tokens with a known shape. There is no guess about text that looks random."""
    for pattern in TOKEN_PATTERNS:
        for match in pattern.finditer(text):
            yield Span(DetectionKind.SECRET, *match.span())
    yield from _find_private_keys(text)


def _find_private_keys(text: str) -> Iterator[Span]:
    position = 0
    while start := PRIVATE_KEY_START.search(text, position):
        end = PRIVATE_KEY_END.search(text, start.end())
        # Security: without an end, all of the rest may be the key.
        position = end.end() if end else len(text)
        yield Span(DetectionKind.SECRET, start.start(), position)
