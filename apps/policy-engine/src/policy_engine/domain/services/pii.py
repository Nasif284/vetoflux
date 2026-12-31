import re
from collections.abc import Callable, Iterator

from policy_engine.domain.enums.detection_kind import DetectionKind
from policy_engine.domain.services.checksums import passes_luhn, passes_mod_97, passes_verhoeff
from policy_engine.domain.value_objects.detection import Span

# A number starts here: no digit before it, and it is not the part after a decimal point.
NUMBER_START = r"(?<![0-9])(?<![0-9]\.)"
NUMBER_END = r"(?![0-9])"
# The digits are a whole row, so any grouping is accepted.
ROW_START = NUMBER_START + r"(?<![0-9][ -])"
ROW_END = r"(?![ -]?[0-9])"
WORD_START = r"(?<![A-Za-z0-9])"
WORD_END = r"(?![A-Za-z0-9])"


def _patterns(*sources: str) -> tuple[re.Pattern[str], ...]:
    return tuple(re.compile(source) for source in sources)


# (?=(...)) finds overlapping candidates: in "1234 4111 1111 ..." the first one is not the card.
CARD_PATTERNS = _patterns(
    rf"{NUMBER_START}([2-6][0-9]{{12,18}}){NUMBER_END}",
    rf"{NUMBER_START}(?=([2-6][0-9]{{3}}([ -])[0-9]{{4}}\2[0-9]{{4}}\2[0-9]{{4}}){NUMBER_END})",
    rf"{NUMBER_START}(?=([2-6][0-9]{{3}}([ -])[0-9]{{4}}\2[0-9]{{4}}\2[0-9]{{4}}\2[0-9]{{1,3}})"
    rf"{NUMBER_END})",
    rf"{NUMBER_START}(?=(3[0-9]{{3}}([ -])[0-9]{{6}}\2[0-9]{{4,5}}){NUMBER_END})",
    rf"{ROW_START}([2-6](?:[ -]?[0-9]){{12,18}}){ROW_END}",
)
AADHAAR_PATTERNS = _patterns(
    rf"{NUMBER_START}([2-9][0-9]{{11}}){NUMBER_END}",
    rf"{NUMBER_START}(?=([2-9][0-9]{{3}}([ -])[0-9]{{4}}\2[0-9]{{4}}){NUMBER_END})",
    rf"{ROW_START}([2-9](?:[ -]?[0-9]){{11}}){ROW_END}",
)
# Cards, Aadhaar and Indian phone numbers all have such a row, and nearly every text has none.
TEN_DIGITS = re.compile(r"[0-9](?:[ -]?[0-9]){9}")

INDIAN_PHONE = re.compile(
    rf"{WORD_START}(?<![0-9]\.)(?:0|91[ -]?)?(?:[6-9][0-9]{{4}}[ -]?[0-9]{{5}}"
    rf"|[6-9][0-9]{{2}}[ -][0-9]{{3}}[ -][0-9]{{4}}){WORD_END}(?!\.[0-9])"
)
# Security: two optional separators in a row would match one in two ways, which is slow.
INTERNATIONAL_PHONE = re.compile(r"\+(?<![A-Za-z0-9]\+)[1-9](?:[ .()-]{0,2}[0-9]){7,14}(?![0-9])")
# The fourth letter says what kind of holder it is; there is no public check digit.
# Security: the search is for its digits, then looks back; a search for letters is ten times slower.
PAN_END = re.compile(
    rf"[0-9]{{4}}[A-Z]{WORD_END}"
    rf"(?<={WORD_START}[A-Z]{{3}}[ABCFGHJKLPT][A-Z][0-9]{{4}}[A-Z])",
    re.IGNORECASE,
)
PAN_LETTERS_BEFORE_DIGITS = 5

EMAIL_DOMAIN = re.compile(r"@(?=\w[\w-]{0,62}+\.)[\w.-]{1,255}+")
EMAIL_TOP_LEVEL = re.compile(r"\.[^\W\d_]{2}")
EMAIL_LOCAL_REVERSED = re.compile(r"[\w.+%'-]{1,64}+")
MAX_EMAIL_LOCAL_LENGTH = 64

IBAN_COUNTRIES = (
    "NO15 BE16 DK18 FK18 FO18 FI18 GL18 NL18 SD18 MK19 SI19 AT20 BA20 EE20 KZ20 LT20 LU20 MN20 "
    "XK20 CH21 HR21 LI21 LV21 BG22 BH22 CR22 DE22 GB22 GE22 IE22 ME22 RS22 VA22 AE23 GI23 IL23 "
    "IQ23 OM23 SO23 TL23 AD24 CZ24 ES24 MD24 PK24 RO24 SA24 SE24 SK24 TN24 VG24 LY25 PT25 ST25 "
    "IS26 TR26 BI27 DJ27 FR27 GR27 IT27 MC27 MR27 SM27 AL28 AZ28 BY28 CY28 DO28 GT28 HN28 HU28 "
    "LB28 NI28 PL28 SV28 BR29 EG29 PS29 QA29 UA29 JO30 KW30 MU30 YE30 MT31 SC31 LC32 RU33"
)
IBAN_CHECK_DIGITS = re.compile(rf"[0-9]{{2}}(?<={WORD_START}[A-Z]{{2}}[0-9]{{2}})", re.IGNORECASE)
IBAN_PATTERNS = {
    entry[:2]: re.compile(
        rf"[A-Z]{{2}}[0-9]{{2}}(?:[ -]?[A-Z0-9]){{{int(entry[2:]) - 4}}}{WORD_END}", re.IGNORECASE
    )
    for entry in IBAN_COUNTRIES.split()
}
SEPARATORS = str.maketrans("", "", " -")


def find_pii(text: str) -> Iterator[Span]:
    """Personal data with a clear shape. Names and postal addresses are not found."""
    if TEN_DIGITS.search(text):
        yield from _checked(DetectionKind.CARD, CARD_PATTERNS, is_card_number, text)
        yield from _checked(DetectionKind.IN_AADHAAR, AADHAAR_PATTERNS, is_aadhaar_number, text)
        for match in INDIAN_PHONE.finditer(text):
            yield Span(DetectionKind.PHONE, *match.span())
    for match in INTERNATIONAL_PHONE.finditer(text):
        yield Span(DetectionKind.PHONE, *match.span())
    for match in PAN_END.finditer(text):
        yield Span(DetectionKind.IN_PAN, match.start() - PAN_LETTERS_BEFORE_DIGITS, match.end())
    yield from _find_ibans(text)
    yield from _find_emails(text)


def find_in_number(number: int | float) -> DetectionKind | None:
    """The kind of a JSON number that is a card or an Aadhaar number."""
    if number != int(number):
        return None
    digits = str(abs(int(number)))
    if is_card_number(digits):
        return DetectionKind.CARD
    if is_aadhaar_number(digits):
        return DetectionKind.IN_AADHAAR
    return None


def is_card_number(digits: str) -> bool:
    # A first digit of 2 to 6 covers the card networks and leaves out times in milliseconds.
    return 13 <= len(digits) <= 19 and digits[0] in "23456" and passes_luhn(digits)


def is_aadhaar_number(digits: str) -> bool:
    return len(digits) == 12 and digits[0] in "23456789" and passes_verhoeff(digits)


def _checked(
    kind: DetectionKind,
    patterns: tuple[re.Pattern[str], ...],
    is_valid: Callable[[str], bool],
    text: str,
) -> Iterator[Span]:
    for pattern in patterns:
        for match in pattern.finditer(text):
            if is_valid(match[1].translate(SEPARATORS)):
                yield Span(kind, *match.span(1))


def _find_ibans(text: str) -> Iterator[Span]:
    for check_digits in IBAN_CHECK_DIGITS.finditer(text):
        start = check_digits.start() - 2
        pattern = IBAN_PATTERNS.get(text[start : start + 2].upper())
        match = pattern.match(text, start) if pattern else None
        if match and passes_mod_97(match[0].translate(SEPARATORS).upper()):
            yield Span(DetectionKind.IBAN, *match.span())


# From the @ outwards, with a limit to each side, so a long text costs linear time.
def _find_emails(text: str) -> Iterator[Span]:
    for match in EMAIL_DOMAIN.finditer(text):
        at = match.start()
        before = text[max(0, at - MAX_EMAIL_LOCAL_LENGTH) : at][::-1]
        local = EMAIL_LOCAL_REVERSED.match(before)
        if local and EMAIL_TOP_LEVEL.search(match[0]):
            length = len(local[0].rstrip(".%'-"))
            if length > 0:
                yield Span(DetectionKind.EMAIL, at - length, at + len(match[0].rstrip("._-")))
