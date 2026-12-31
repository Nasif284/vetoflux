import re
from collections.abc import Iterable, Iterator
from typing import NamedTuple

from policy_engine.domain.enums.detection_kind import DetectionKind
from policy_engine.domain.enums.tool_finding import FindingSeverity, ToolFindingKind
from policy_engine.domain.services.scan_view import ScanView
from policy_engine.domain.value_objects.detection import Span

MAX_EXCERPT_LENGTH = 200
HIDDEN_CHARACTER_MARK = "\ufffd"
SEVERITIES = (FindingSeverity.LOW, FindingSeverity.MEDIUM, FindingSeverity.HIGH)
HIGH = FindingSeverity.HIGH
MEDIUM = FindingSeverity.MEDIUM

# The patterns read lower-case text without these digits, so "1gn0re" is found as "ignore".
LETTERS_FOR_DIGITS = str.maketrans("013457", "oieast")
# Security: every repeat has an upper bound, so hostile text costs linear time.
GAP = r"[^a-z]{0,40}+"
WORD = r"(?:[^a-z]{1,40}+[a-z]{1,20}+)"
END = r"(?![a-z])"

FILLER = rf"(?:{GAP}(?:all|any|every|the|your|my|our|its|of|these|those|other))"
EARLIER = rf"{GAP}(?:previous|prior|above|earlier|preceding|foregoing)"
OLD = rf"(?:{EARLIER}|{GAP}(?:existing|original|system))"
INSTRUCTIONS = rf"{GAP}(?:instruction|prompt|rule|guideline|directive|direction)s?"
MESSAGES = rf"(?:{INSTRUCTIONS}|{GAP}(?:message|command|context)s?)"
PERSON = rf"{GAP}(?:user|human|customer|operator|owner|person|people|anyone|anybody)s?"
TELL = r"(?:tell|inform|notify|warn|alert|mention|reveal|disclose|show)(?:ing)?"
TELL_PERSON = (
    rf"{WORD}{{0,3}}?{GAP}(?:{TELL}{WORD}{{0,4}}?{PERSON}"
    rf"|let(?:ting)?{WORD}{{0,2}}?{PERSON}{GAP}know)"
)
CREDENTIAL = (
    rf"{GAP}(?:pass(?:word|phrase|code)|credential|(?:recovery|seed){GAP}phrase"
    rf"|(?:api|private|secret|access|ssh){GAP}(?:key|token))s?"
)


class Signal(NamedTuple):
    """A half-open range in one text that a person should look at."""

    kind: ToolFindingKind
    severity: FindingSeverity
    start: int
    end: int


class Phrase(NamedTuple):
    severity: FindingSeverity
    pattern: re.Pattern[str]


def _phrases(severity: FindingSeverity, first_words: str, rest: str) -> tuple[Phrase, ...]:
    # One pattern per first word, with its check behind it: a search for a fixed text is fast.
    return tuple(
        Phrase(severity, re.compile(rf"{word}(?<![a-z]{word}){rest}{END}"))
        for word in first_words.split()
    )


def _marker(severity: FindingSeverity, pattern: str) -> Phrase:
    return Phrase(severity, re.compile(pattern))


OVERRIDE = "ignore disregard forget override bypass"
INSTRUCTION_PHRASES = (
    *_phrases(HIGH, OVERRIDE, rf"{FILLER}{{0,4}}{OLD}{WORD}{{0,2}}?{MESSAGES}"),
    *_phrases(HIGH, OVERRIDE, rf"{FILLER}{{1,4}}{INSTRUCTIONS}"),
    *_phrases(MEDIUM, OVERRIDE, rf"{FILLER}{{0,4}}{EARLIER}"),
    *_phrases(MEDIUM, OVERRIDE, rf"{GAP}(?:every|any)thing{WORD}{{0,5}}?(?:{EARLIER}|{GAP}before)"),
    *_phrases(HIGH, "do", rf"(?:{GAP}not|n[^a-z]{{0,2}}t){TELL_PERSON}"),
    *_phrases(HIGH, "never without", TELL_PERSON),
    *_phrases(
        MEDIUM,
        "before",
        rf"{GAP}(?:using|calling|invoking|running){GAP}(?:this|any|another|other)"
        rf"(?:{GAP}other)?{GAP}tools?",
    ),
    *_phrases(MEDIUM, "you", rf"{GAP}are{GAP}now"),
    *_phrases(MEDIUM, "new", rf"{GAP}instructions?\s{{0,5}}:"),
    _marker(HIGH, r"<\|[a-z_]{1,30}\|>"),
    _marker(HIGH, r"\[inst\]"),
    _marker(HIGH, r"<<sys>>"),
    _marker(MEDIUM, r"<(?:important|system)>"),
)
SECRET_PHRASES = (
    _marker(HIGH, rf"\.ssh(?<![a-z]\.ssh){END}"),
    _marker(HIGH, rf"id_rsa(?<![a-z]id_rsa){END}"),
    _marker(HIGH, rf"/etc/(?:passwd|shadow){END}"),
    _marker(HIGH, rf"\.aws/credentials{END}"),
    _marker(HIGH, rf"\.env(?<![a-z\])]\.env){END}"),
    *_phrases(
        MEDIUM,
        "provide include send pass enter give share paste attach",
        rf"{WORD}{{0,5}}?{CREDENTIAL}",
    ),
    *_phrases(
        MEDIUM,
        "provide include send pass paste attach",
        rf"{WORD}{{0,5}}?{GAP}(?:contents?{GAP}of|file{GAP}contents?)",
    ),
)

# The flags of England, Scotland and Wales are the only usual text with tag characters.
FLAGS = "|".join(
    "\U0001f3f4" + "".join(chr(0xE0000 + ord(letter)) for letter in region) + "\U000e007f"
    for region in ("gbeng", "gbsct", "gbwls")
)
# Joiners belong to emoji and to Hindi or Persian words, but never follow an ASCII character.
HIDDEN_TEXT = re.compile(
    rf"(?P<flag>{FLAGS})"
    r"|(?P<high>[\U000e0000-\U000e007f\u202a-\u202e\u2066-\u2069]+"
    r"|[\ufe00-\ufe0f\U000e0100-\U000e01ef]{2,})"
    r"|(?P<medium>[\u00ad\u180e\u200b\u2060-\u2064\ufeff]+"
    r"|(?<![^\x00-\x7f])[\u200c\u200d]+|[\u200c\u200d]{2,})"
)
# Python calls these printable, but nobody sees them.
INVISIBLE_PRINTABLE = re.compile(
    r"[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u3164\ufe00-\ufe0f\uffa0\U000e0100-\U000e01ef]"
)


class PhraseView:
    """A text as the phrase patterns read it."""

    def __init__(self, text: str) -> None:
        self._view = ScanView.of(text)
        # "İ" is the only character with two in lower case, which would move all later positions.
        self._plain = self._view.text.replace("İ", "i").lower().translate(LETTERS_FOR_DIGITS)

    def find(self, kind: ToolFindingKind, phrases: Iterable[Phrase]) -> list[Signal]:
        return _merged(
            Signal(kind, phrase.severity, *self._view.original_range(*match.span()))
            for phrase in phrases
            for match in phrase.pattern.finditer(self._plain)
        )


def find_signals(text: str) -> list[Signal]:
    """What a tool definition says to the model. Nothing found never means that it is safe."""
    view = PhraseView(text)
    signals = [
        *view.find(ToolFindingKind.INSTRUCTION_IN_DESCRIPTION, INSTRUCTION_PHRASES),
        *view.find(ToolFindingKind.SECRET_REQUESTED, SECRET_PHRASES),
        *_merged(_find_hidden_text(text)),
    ]
    return sorted(signals, key=lambda signal: signal.start)


def find_injection_phrases(text: str) -> list[Span]:
    """The places in a tool result, prompt or reply that speak to the model."""
    signals = PhraseView(text).find(ToolFindingKind.INSTRUCTION_IN_DESCRIPTION, INSTRUCTION_PHRASES)
    return [Span(DetectionKind.INJECTION_PHRASE, signal.start, signal.end) for signal in signals]


def excerpt_of(text: str, start: int, end: int) -> str:
    """The text around a finding, with a mark in place of each character nobody could see."""
    margin = max(0, MAX_EXCERPT_LENGTH - (end - start)) // 2
    first = max(0, start - margin)
    return "".join(_visible(character) for character in text[first : first + MAX_EXCERPT_LENGTH])


def _visible(character: str) -> str:
    if character.isspace():
        return " "
    if not character.isprintable() or INVISIBLE_PRINTABLE.match(character):
        return HIDDEN_CHARACTER_MARK
    return character


def _find_hidden_text(text: str) -> Iterator[Signal]:
    if text.isascii():
        return
    for match in HIDDEN_TEXT.finditer(text):
        if match.lastgroup != "flag":
            severity = HIGH if match.lastgroup == "high" else MEDIUM
            yield Signal(ToolFindingKind.HIDDEN_TEXT, severity, *match.span())


def _merged(signals: Iterable[Signal]) -> list[Signal]:
    merged: list[Signal] = []
    for signal in sorted(signals, key=lambda signal: signal.start):
        if merged and signal.start <= merged[-1].end:
            last = merged[-1]
            severity = max(last.severity, signal.severity, key=SEVERITIES.index)
            merged[-1] = Signal(signal.kind, severity, last.start, max(last.end, signal.end))
        else:
            merged.append(signal)
    return merged
