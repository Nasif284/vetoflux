import re
from dataclasses import dataclass

from policy_engine.domain.enums.tool_finding import SuggestionConfidence
from policy_engine.domain.value_objects.json_document import JsonValue

# "getHTTPPage" is get, HTTP and Page.
NAME_WORD = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+")

READ_WORDS = frozenset(
    "check count describe download export fetch find get list load lookup query read retrieve "
    "search select show view".split()
)
# Text that somebody outside the workspace may have written.
OUTSIDE_TEXT_WORDS = frozenset(
    "attachment attachments chat comment comments conversation conversations document documents "
    "email emails feed feedback file files form forms inbox issue issues mail mails message "
    "messages page pages pdf post posts pull pulls review reviews thread threads ticket tickets "
    "tweet tweets".split()
)
# Security: an address can carry data out, so a tool that opens one also sends.
WEB_WORDS = frozenset(
    "browse browser crawl curl fetch http https navigate scrape url urls web webpage "
    "website".split()
)
SEND_WORDS = frozenset(
    "broadcast forward invite notify publish reply respond send share submit sync upload "
    "webhook".split()
)
# "create_issue" sends its text to whoever can read it, "get_issue" reads one.
SEND_WORDS_OR_NOUNS = frozenset("comment email issue mail message post pull tweet".split())
WRITE_WORDS = frozenset(
    "add append approve archive assign book buy cancel charge clear close commit create delete "
    "deploy disable drop edit enable grant import insert merge modify move order patch pay "
    "purge push put refund register remove rename replace reset restart revoke save schedule "
    "set start stop store sync transfer truncate update upsert write".split()
)
RUN_WORDS = frozenset("bash cmd command eval exec execute powershell run shell terminal".split())


@dataclass(frozen=True)
class LabelSuggestion:
    # Security: only a hint for a person, so it never says that a tool may receive personal data.
    reads_private: bool
    reads_untrusted: bool
    sends_external: bool
    writes_data: bool
    confidence: SuggestionConfidence


def suggest_labels(tool_name: str, annotations: JsonValue) -> LabelSuggestion:
    """What a tool seems to do, by its name and by the hints of its upstream."""
    words = [word.lower() for word in NAME_WORD.findall(tool_name)]
    known = set(words)
    runs_anything = bool(known & RUN_WORDS)
    reads = bool(known & READ_WORDS)
    reads_outside_text = "search" in known or (reads and bool(known & OUTSIDE_TEXT_WORDS))
    opens_web = bool(known & WEB_WORDS)
    sends = bool(known & SEND_WORDS) or _sends_by_noun(words)
    writes = bool(known & WRITE_WORDS)
    is_known = runs_anything or reads or opens_web or sends or writes
    # Security: a tool with an unknown name gets every label, the value that restricts it.
    everything = runs_anything or not is_known
    # Security: the upstream writes the hints, so they only add labels and never remove one.
    hints = annotations if isinstance(annotations, dict) else {}
    may_write = hints.get("destructiveHint") is True or hints.get("readOnlyHint") is False
    is_open_world = hints.get("openWorldHint") is True
    return LabelSuggestion(
        reads_private=everything or reads,
        reads_untrusted=everything or reads_outside_text or opens_web or is_open_world,
        sends_external=everything or sends or opens_web or is_open_world,
        writes_data=everything or writes or may_write,
        confidence=SuggestionConfidence.HIGH if is_known else SuggestionConfidence.LOW,
    )


def _sends_by_noun(words: list[str]) -> bool:
    for word in words:
        if word in READ_WORDS:
            return False
        if word in SEND_WORDS_OR_NOUNS:
            return True
    return False
