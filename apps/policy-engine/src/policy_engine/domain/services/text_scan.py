from bisect import bisect_right
from collections.abc import Callable, Iterable
from itertools import accumulate, chain, islice

from policy_engine.domain.enums.detection_kind import DetectionKind
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.services.credential_patterns import find_credentials
from policy_engine.domain.services.pii import find_pii
from policy_engine.domain.services.scan_view import ScanView
from policy_engine.domain.value_objects.detection import Span

# The most sensitive first: it names a range that several kinds share.
KINDS_BY_SENSITIVITY = (
    DetectionKind.SECRET,
    DetectionKind.CARD,
    DetectionKind.IN_AADHAAR,
    DetectionKind.IN_PAN,
    DetectionKind.IBAN,
    DetectionKind.EMAIL,
    DetectionKind.PHONE,
)
# No pattern accepts this character, just as none accepts the brackets of a placeholder.
BLANK = "\0"
MAX_ROUNDS = 10
# Before merging. Far more than the findings one call may have, so only hostile text gets here.
MAX_CANDIDATES = 2_000


def find_spans(text: str, check_time: Callable[[], object]) -> list[Span]:
    """Every place to mask, sorted, in Python characters. `check_time` raises when it is up."""
    view = ScanView.of(text)
    rest = view.text
    found: list[Span] = []
    # Without a found value, what is left can have a shape of its own, so it is read again.
    for _ in range(MAX_ROUNDS):
        # Security: hostile text can need every round, and ten large ones hold up all tenants.
        check_time()
        spans = _merged(_find(rest))
        if not spans:
            return sorted(
                (Span(kind, *view.original_range(start, end)) for kind, start, end in found),
                key=lambda span: span.start,
            )
        found += spans
        rest = _without(rest, spans)
    raise PolicyEngineErrors.payload_too_large()


def texts_with_findings(texts: list[str]) -> set[str]:
    """The texts in which find_spans finds something."""
    return texts_with(texts, _find_candidates)


def texts_with(texts: list[str], find: Callable[[str], Iterable[Span]]) -> set[str]:
    """The texts worth a search of their own. One search is far faster than thousands."""
    starts = list(accumulate((len(text) + len(BLANK) for text in texts), initial=0))
    found: set[str] = set()
    for _, start, end in find(BLANK.join(texts)):
        # A private key without an end, or a phrase, can reach into the next texts.
        found.update(texts[bisect_right(starts, start) - 1 : bisect_right(starts, end - 1)])
    return found


def to_utf16(text: str, spans: list[Span]) -> list[Span]:
    """The same sorted spans, counted the way JavaScript counts."""
    if text.isascii():
        return spans
    result = []
    position = units = 0
    for kind, start, end in spans:
        units += _utf16_length(text[position:start])
        length = _utf16_length(text[start:end])
        result.append(Span(kind, units, units + length))
        position = end
        units += length
    return result


def _find_candidates(text: str) -> list[Span]:
    view = ScanView.of(text)
    return [Span(kind, *view.original_range(start, end)) for kind, start, end in _find(view.text)]


def _find(text: str) -> list[Span]:
    spans = list(islice(chain(find_credentials(text), find_pii(text)), MAX_CANDIDATES + 1))
    # Security: checking every candidate could hold up the other tenants for half a second.
    if len(spans) > MAX_CANDIDATES:
        raise PolicyEngineErrors.payload_too_large()
    return spans


def _utf16_length(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def _merged(spans: Iterable[Span]) -> list[Span]:
    merged: list[Span] = []
    for span in sorted(spans, key=lambda span: span.start):
        if merged and span.start < merged[-1].end:
            last = merged[-1]
            kind = min(last.kind, span.kind, key=KINDS_BY_SENSITIVITY.index)
            merged[-1] = Span(kind, last.start, max(last.end, span.end))
        else:
            merged.append(span)
    return merged


def _without(text: str, spans: list[Span]) -> str:
    parts = []
    position = 0
    for _, start, end in spans:
        parts += [text[position:start], BLANK * (end - start)]
        position = end
    return "".join([*parts, text[position:]])
