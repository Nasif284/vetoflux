import contextlib
import json
import time
from itertools import pairwise
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from policy_engine.domain.enums.detection_kind import DetectionKind
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.services import text_scan
from policy_engine.domain.services.checksums import passes_luhn, passes_mod_97, passes_verhoeff
from policy_engine.domain.services.text_scan import find_spans, to_utf16
from policy_engine.domain.value_objects.detection import Span

Kind = DetectionKind
VECTORS = json.loads(
    (Path(__file__).parents[3] / "vectors" / "ranges-from-javascript.json").read_text("utf-8")
)


def with_luhn_digit(prefix: str) -> str:
    return next(prefix + d for d in "0123456789" if passes_luhn(prefix + d))


def with_verhoeff_digit(prefix: str) -> str:
    return next(prefix + d for d in "0123456789" if passes_verhoeff(prefix + d))


def iban_of(country: str, bban: str) -> str:
    number = "".join(str(int(character, 36)) for character in bban + country + "00")
    return f"{country}{98 - int(number) % 97:02d}{bban}"


def in_groups(value: str, *sizes: int, by: str = " ") -> str:
    groups = []
    for size in sizes:
        groups.append(value[:size])
        value = value[size:]
    assert not value
    return by.join(groups)


CARD = "4111111111111111"
AADHAAR = with_verhoeff_digit("23456789012")
# Also reads as the phone number 91 98765 43216.
AADHAAR_LIKE_A_PHONE = with_verhoeff_digit("91987654321")
IBAN = "GB82WEST12345698765432"
# Security: fake keys are joined from parts, so that no scanner takes this file for a leak.
ALNUM_43 = "aB3" * 14 + "z"
PLATFORM_KEY = "vf" + "_live_" + ALNUM_43
MODEL_KEY = "sk" + "-" + "a1" * 12
AWS_KEY = "AK" + "IA" + "ABCD2345" * 2
GIT_TOKEN = "gh" + "p_" + "a1B2" * 9
JWT = ".".join(["ey" + "JhbGciOiJIUzI1NiJ9", "ey" + "JzdWIiOiIxMjMifQ", "c2ln" * 8])
PEM_BEGIN = "-----BEGIN " + "RSA PRIVATE" + " KEY-----"
PEM_END = "-----END " + "RSA PRIVATE" + " KEY-----"
PEM_BODY = "\nMIIEowIBAAKCAQEA0\nabc+def/ghi=\n"
PEM = PEM_BEGIN + PEM_BODY + PEM_END


def no_time_limit() -> None:
    pass


def found(text: str) -> list[tuple[DetectionKind, str]]:
    return [(span.kind, text[span.start : span.end]) for span in find_spans(text, no_time_limit)]


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("", id="empty"),
        pytest.param("a@b", id="email-without-a-dot"),
        pytest.param("ask @name today", id="mention"),
        pytest.param("user@10.0.0.1", id="email-at-an-ip-address"),
        pytest.param("4111 1111 1111 1112", id="card-wrong-luhn"),
        pytest.param(with_luhn_digit("176713920000"), id="millisecond-timestamp"),
        pytest.param(with_luhn_digit("711111111111111"), id="card-first-digit-7"),
        pytest.param(with_luhn_digit("911111111111111"), id="card-first-digit-9"),
        pytest.param("0." + CARD, id="card-as-decimals"),
        pytest.param("12" + CARD, id="card-inside-a-longer-block"),
        pytest.param(with_luhn_digit("41111111111"), id="12-digits-with-luhn"),
        pytest.param(with_luhn_digit("4111111111111111111"), id="20-digits-with-luhn"),
        pytest.param("0000 0000 0000 0000", id="all-zeros"),
        pytest.param("0000000000000000", id="all-zeros-in-one-block"),
        pytest.param(AADHAAR[:-1] + str((int(AADHAAR[-1]) + 1) % 10), id="aadhaar-wrong-digit"),
        pytest.param(with_verhoeff_digit("12345678901"), id="aadhaar-first-digit-1"),
        pytest.param(with_verhoeff_digit("02345678901"), id="aadhaar-first-digit-0"),
        pytest.param("1" + AADHAAR, id="aadhaar-inside-a-longer-block"),
        pytest.param("+1234567", id="phone-7-digits"),
        pytest.param("+1234567890123456", id="phone-16-digits"),
        pytest.param("5876543210", id="ten-digits-starting-with-5"),
        pytest.param("98765432101", id="eleven-digits"),
        pytest.param("a9876543210f", id="ten-digits-inside-a-hash"),
        pytest.param("9876543210x", id="ten-digits-before-a-letter"),
        pytest.param("x9876543210", id="ten-digits-after-a-letter"),
        pytest.param("1.9876543210", id="ten-digits-as-decimals"),
        pytest.param("9876543210.5", id="ten-digits-before-a-decimal-point"),
        pytest.param("ABCDE1234F", id="pan-fourth-letter-d"),
        pytest.param("ABCEE1234F", id="pan-fourth-letter-e"),
        pytest.param("ABCZE1234F", id="pan-fourth-letter-z"),
        pytest.param("XABCPE1234F", id="pan-after-a-letter"),
        pytest.param("ABCPE1234F9", id="pan-before-a-digit"),
        pytest.param("GB83 WEST 1234 5698 7654 32", id="iban-wrong-check"),
        pytest.param(iban_of("DE", "3704004405320130001"), id="iban-too-long-for-its-country"),
        pytest.param(iban_of("ZZ", "370400440532013000"), id="iban-unknown-country"),
        pytest.param("task-abcdefghijklmnopqrstuvwxyz", id="sk-inside-a-word"),
        pytest.param("sk" + "-" + "a" * 19, id="model-key-too-short"),
        pytest.param("sk" + "_live_" + "a" * 15, id="payment-key-too-short"),
        pytest.param("vf" + "_live_abc", id="platform-key-too-short"),
        pytest.param("AK" + "IA" + "A" * 15, id="aws-id-too-short"),
        pytest.param("gh" + "p_" + "a" * 35, id="git-token-too-short"),
        pytest.param("ey" + "JhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0", id="jwt-with-two-parts"),
        pytest.param("-----BEGIN PUBLIC KEY-----\nMIIB\n-----END PUBLIC KEY-----", id="public-key"),
        pytest.param("[EMAIL_1] [CARD_7] [IN_AADHAAR_2] [SECRET_1]", id="placeholders"),
    ],
)
def test_finds_nothing_in(text: str) -> None:
    assert find_spans(text, no_time_limit) == []


@pytest.mark.parametrize(
    "value",
    [
        pytest.param("ravi.kumar@example.com", id="plain"),
        pytest.param("ravi.kumar+news@example.com", id="plus-tag"),
        pytest.param("r_k-1@mail.eu.example.co.in", id="sub-domains"),
        pytest.param("josé@example.com", id="non-ascii-local-part"),
        pytest.param("jose\u0301@example.com", id="combining-mark"),
        pytest.param("ravi\uff20example.com", id="full-width-at"),
        pytest.param("ra\u200bvi@exam\u00adple.com", id="hidden-characters"),
    ],
)
def test_finds_an_email_without_the_full_stop_after_it(value: str) -> None:
    assert found(f"Mail {value}.") == [(Kind.EMAIL, value)]


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(CARD, id="one-block"),
        pytest.param("5555555555554444", id="first-digit-5"),
        pytest.param(with_luhn_digit("222100000000000"), id="first-digit-2"),
        pytest.param("4222222222222", id="13-digits"),
        pytest.param("4111111111111111110", id="19-digits"),
        pytest.param("4111 1111 1111 1111", id="4-4-4-4-spaces"),
        pytest.param("4111-1111-1111-1111", id="4-4-4-4-hyphens"),
        pytest.param("4111 1111 1111 1111 3", id="4-4-4-4-1"),
        pytest.param("4111 1111 1111 1111 110", id="4-4-4-4-3"),
        pytest.param("3782 822463 10005", id="4-6-5"),
        pytest.param("3622-720627-1667", id="4-6-4"),
        pytest.param("41111 11111 11111 1", id="other-grouping-as-the-whole-row"),
        pytest.param("\uff14" + "\uff11" * 15, id="full-width-digits"),
        pytest.param("\u096a" + "\u0967" * 15, id="devanagari-digits"),
        pytest.param("4111\u200b1111\u200b1111\u200b1111", id="zero-width-spaces"),
        pytest.param("4111\u00a01111\u00a01111\u00a01111", id="no-break-spaces"),
        pytest.param("4111\u20131111\u20131111\u20131111", id="en-dashes"),
    ],
)
def test_finds_a_card(value: str) -> None:
    assert found(f"card {value} ok") == [(Kind.CARD, value)]


def test_finds_only_the_card_inside_a_longer_row_of_numbers() -> None:
    assert found("1234 4111 1111 1111 1111 123") == [(Kind.CARD, "4111 1111 1111 1111")]


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(AADHAAR, id="one-block"),
        pytest.param(in_groups(AADHAAR, 4, 4, 4), id="4-4-4-spaces"),
        pytest.param(in_groups(AADHAAR, 4, 4, 4, by="-"), id="4-4-4-hyphens"),
        pytest.param(in_groups(AADHAAR, 5, 7), id="other-grouping-as-the-whole-row"),
        pytest.param(AADHAAR_LIKE_A_PHONE, id="wins-over-phone"),
    ],
)
def test_finds_an_aadhaar_number(value: str) -> None:
    assert found(f"id {value} ok") == [(Kind.IN_AADHAAR, value)]


@pytest.mark.parametrize(
    "value",
    [
        pytest.param("+91 98765 43210", id="india"),
        pytest.param("+1 (415) 555-2671", id="brackets"),
        pytest.param("+44.20.7946.0958", id="dots"),
        pytest.param("+14155552671", id="one-block"),
        pytest.param("+12345678", id="8-digits"),
        pytest.param("+123456789012345", id="15-digits"),
        pytest.param("9876543210", id="ten-digits"),
        pytest.param("6000000001", id="starts-with-6"),
        pytest.param("98765 43210", id="5-5"),
        pytest.param("987-654-3210", id="3-3-4"),
        pytest.param("09876543210", id="after-0"),
        pytest.param("919876543210", id="after-91"),
    ],
)
def test_finds_a_phone_number(value: str) -> None:
    assert found(f"call {value}.") == [(Kind.PHONE, value)]


@pytest.mark.parametrize("letter", list("ABCFGHJKLPT"))
def test_finds_a_pan_with_each_holder_letter(letter: str) -> None:
    value = f"ABC{letter}E1234F"

    assert found(f"PAN {value}.") == [(Kind.IN_PAN, value)]


@pytest.mark.parametrize(
    ("text", "value"),
    [
        pytest.param("abcpe1234f", "abcpe1234f", id="lower-case"),
        pytest.param("pan_ABCPE1234F_x", "ABCPE1234F", id="between-underscores"),
    ],
)
def test_finds_a_pan(text: str, value: str) -> None:
    assert found(text) == [(Kind.IN_PAN, value)]


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(IBAN, id="compact"),
        pytest.param("GB82 WEST 1234 5698 7654 32", id="spaced"),
        pytest.param(IBAN.lower(), id="lower-case"),
        pytest.param("DE89 3704 0044 0532 0130 00", id="germany"),
        pytest.param("NL91ABNA0417164300", id="netherlands"),
    ],
)
def test_finds_an_iban_and_not_the_text_after_it(value: str) -> None:
    assert found(f"pay {value} PLEASE") == [(Kind.IBAN, value)]


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(PLATFORM_KEY, id="platform-live"),
        pytest.param("vf" + "_test_" + ALNUM_43, id="platform-test"),
        pytest.param(MODEL_KEY, id="model-key"),
        pytest.param("sk" + "-proj-" + "a1B2" * 10, id="model-project-key"),
        pytest.param("sk" + "_live_" + "a1" * 8, id="payment-live"),
        pytest.param("rk" + "_live_" + "a1" * 8, id="payment-restricted"),
        pytest.param(AWS_KEY, id="aws-long-term"),
        pytest.param("AS" + "IA" + "ABCD2345" * 2, id="aws-temporary"),
        pytest.param(GIT_TOKEN, id="git-personal"),
        pytest.param("gh" + "o_" + "a1B2" * 9, id="git-oauth"),
        pytest.param("gh" + "s_" + "a1B2" * 9, id="git-server"),
        pytest.param("xo" + "xb-" + "123456789012-1234567890123-" + "aB3d" * 6, id="chat-bot"),
        pytest.param("xo" + "xp-" + "123456789012-1234567890123-" + "aB3d" * 6, id="chat-user"),
        pytest.param(JWT, id="jwt"),
        pytest.param(PEM, id="pem-block"),
    ],
)
def test_finds_a_credential(value: str) -> None:
    assert found(f"use {value} now") == [(Kind.SECRET, value)]


def test_a_private_key_without_an_end_line_runs_to_the_end_of_the_text() -> None:
    value = PEM_BEGIN + PEM_BODY + "and everything after it"

    assert found(f"here: {value}") == [(Kind.SECRET, value)]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        pytest.param(f"{MODEL_KEY}@example.com", Kind.SECRET, id="credential-over-email"),
        pytest.param(f"{CARD}@example.com", Kind.CARD, id="card-over-email"),
        pytest.param(f"{AADHAAR}@example.com", Kind.IN_AADHAAR, id="aadhaar-over-email"),
        pytest.param("ABCPE1234F@example.com", Kind.IN_PAN, id="pan-over-email"),
        pytest.param("9876543210@example.com", Kind.EMAIL, id="email-over-phone"),
    ],
)
def test_merges_overlaps_and_names_the_more_sensitive_kind(
    text: str, expected: DetectionKind
) -> None:
    assert find_spans(text, no_time_limit) == [Span(expected, 0, len(text))]


def test_positions_are_code_points_of_the_original_text_in_order() -> None:
    text = "😀 e\u0301 a@example.com 𠀀 4111\u200b 1111 1111 1111"

    assert find_spans(text, no_time_limit) == [Span(Kind.EMAIL, 5, 18), Span(Kind.CARD, 21, 41)]


@pytest.mark.parametrize(
    ("text", "spans", "expected"),
    [
        pytest.param("abc", [], [], id="no-spans"),
        pytest.param("abc", [(1, 3)], [(1, 3)], id="ascii"),
        pytest.param("😀 abc", [(2, 5)], [(3, 6)], id="emoji-before"),
        pytest.param("a😀b", [(1, 2)], [(1, 3)], id="emoji-inside"),
        pytest.param("é😀x𠀀y", [(0, 1), (2, 3), (4, 5)], [(0, 1), (3, 4), (6, 7)], id="several"),
    ],
)
def test_converts_to_utf_16(
    text: str, spans: list[tuple[int, int]], expected: list[tuple[int, int]]
) -> None:
    converted = to_utf16(text, [Span(Kind.EMAIL, *span) for span in spans])

    assert converted == [Span(Kind.EMAIL, *span) for span in expected]


@pytest.mark.parametrize(
    "vector",
    VECTORS,
    ids=[f"{index}-{vector['kind']}" for index, vector in enumerate(VECTORS)],
)
def test_finds_the_range_javascript_cuts(vector: dict[str, str | int]) -> None:
    text = str(vector["text"])
    expected = Span(DetectionKind(str(vector["kind"])), int(vector["start"]), int(vector["end"]))

    assert to_utf16(text, find_spans(text, no_time_limit)) == [expected]


@given(st.text(st.sampled_from("a1é\u0301 😀𠀀\u200b")), st.data())
def test_to_utf16_cuts_the_same_text_as_python(text: str, data: st.DataObject) -> None:
    cuts = sorted(data.draw(st.sets(st.integers(0, len(text)), max_size=8)))
    spans = [Span(Kind.EMAIL, a, b) for a, b in zip(cuts[::2], cuts[1::2], strict=False)]
    encoded = text.encode("utf-16-le")

    converted = to_utf16(text, spans)

    assert [encoded[2 * s.start : 2 * s.end] for s in converted] == [
        text[s.start : s.end].encode("utf-16-le") for s in spans
    ]


def digits(count: int) -> st.SearchStrategy[str]:
    return st.text("0123456789", min_size=count, max_size=count)


letters = st.text("abcdefgh", min_size=1, max_size=8)
cards = st.builds(
    lambda first, rest: with_luhn_digit(first + rest), st.sampled_from("23456"), digits(14)
)
aadhaars = st.builds(
    lambda first, rest: with_verhoeff_digit(first + rest), st.sampled_from("23456789"), digits(10)
)
indian_phones = st.builds(str.__add__, st.sampled_from("6789"), digits(9))
ibans = st.builds(
    lambda bank, account: iban_of("GB", bank + account),
    st.text("ABCDEFGH", min_size=4, max_size=4),
    digits(14),
)
planted = st.one_of(
    st.builds("{}+{}@{}.example.com".format, letters, digits(3), letters),
    cards,
    cards.map(lambda card: in_groups(card, 4, 4, 4, 4)),
    cards.map(lambda card: in_groups(card, 4, 4, 4, 4, by="-")),
    cards.map(lambda card: "\u200b".join(card)),
    cards.map(lambda card: card.translate({ord(d): 0xFF10 + int(d) for d in "0123456789"})),
    aadhaars,
    aadhaars.map(lambda number: in_groups(number, 4, 4, 4)),
    indian_phones,
    indian_phones.map(lambda number: "+91 " + in_groups(number, 5, 5)),
    st.builds(
        "ABC{}E{}{}".format, st.sampled_from("ABCFGHJKLPT"), digits(4), st.sampled_from("AFKZ")
    ),
    ibans,
    ibans.map(lambda iban: in_groups(iban, 4, 4, 4, 4, 4, 2)),
    st.sampled_from([PLATFORM_KEY, MODEL_KEY, AWS_KEY, GIT_TOKEN, JWT, PEM]),
)
noise = st.lists(
    st.sampled_from([*"abcXYZ0123456789 .-()+@_", "é", "\u0301", "😀", "𠀀", "\u200b"]),
    max_size=12,
).map("".join)
# Each one ends a row of numbers and a word, so noise cannot change what a planted value is.
walls = st.sampled_from([" ; ", " , ", "\n| ", " 😀; ", " é: "])


@st.composite
def planted_texts(draw: st.DrawFn) -> tuple[str, list[tuple[int, int]]]:
    text = draw(noise)
    places = []
    for value in draw(st.lists(planted, min_size=1, max_size=4)):
        text += draw(walls)
        places.append((len(text), len(text) + len(value)))
        text += value + draw(walls) + draw(noise)
    return text, places


@given(planted_texts())
def test_spans_are_sorted_never_overlap_and_lie_inside_the_text(
    case: tuple[str, list[tuple[int, int]]],
) -> None:
    text, _ = case

    spans = find_spans(text, no_time_limit)

    assert all(0 <= span.start < span.end <= len(text) for span in spans)
    assert all(left.end <= right.start for left, right in pairwise(spans))


@given(planted_texts())
def test_masking_every_range_leaves_nothing_to_find_and_no_part_of_a_planted_value(
    case: tuple[str, list[tuple[int, int]]],
) -> None:
    text, places = case
    spans = find_spans(text, no_time_limit)

    covered = {position for span in spans for position in range(span.start, span.end)}
    masked = text
    for span in reversed(spans):
        masked = masked[: span.start] + "[X]" + masked[span.end :]

    left = [i for start, end in places for i in range(start, end) if text[i].isalnum()]
    assert [text[i] for i in left if i not in covered] == []
    assert find_spans(masked, no_time_limit) == []


HOSTILE_UNITS = {
    "letters": "a",
    "a-at": "a@",
    "ats": "@",
    "a-dot": "a.",
    "fours": "4",
    "four-space": "4 ",
    "four-hyphen": "4-",
    "groups": "4111 ",
    "wrong-cards": "4111 1111 1111 1112 ",
    "plus-one": "+1",
    "plus-one-space": "+1 ",
    "phone-with-a-digit-too-many": "+1" + " 2" * 7 + "3" * 8 + ",",
    "phones": "9876543210 ",
    "iban-start": "GB82 ",
    "iban-compact": "GB82WEST",
    "pan": "ABCPE1234",
    "sk": "sk-",
    "jwt-start": "eyJ",
    "jwt-hyphen": "eyJ-",
    "jwt-dot": "eyJaaaaaaaa.",
    "pem-begin": "-----BEGIN " + "PRIVATE" + " KEY-----",
    "pem-half": "-----BEGIN ",
    "placeholders": "[EMAIL_1]",
    "non-ascii": "é",
    "zero-width": "\u200b",
}


def seconds_to_scan(unit: str, length: int) -> float:
    text = (unit * (length // len(unit) + 1))[:length]
    started = time.perf_counter()
    # Refusing a text with too many candidates is a good answer too.
    with contextlib.suppress(DomainError):
        find_spans(text, no_time_limit)
    return time.perf_counter() - started


@pytest.mark.parametrize("unit", HOSTILE_UNITS.values(), ids=HOSTILE_UNITS.keys())
def test_no_pattern_takes_more_than_linear_time_on_hostile_text(unit: str) -> None:
    small = seconds_to_scan(unit, 64 * 1024)
    large = seconds_to_scan(unit, 256 * 1024)

    assert large < 1
    assert large < 10 * small + 0.02


@pytest.mark.parametrize(
    "unit",
    [
        pytest.param("4111 ", id="overlapping-candidates"),
        pytest.param("a@b.co ", id="emails"),
    ],
)
def test_refuses_a_text_with_far_too_many_candidates(unit: str) -> None:
    with pytest.raises(DomainError) as caught:
        find_spans(unit * 6_000, no_time_limit)

    assert caught.value.code is ErrorCode.PAYLOAD_TOO_LARGE


def test_reads_a_text_with_2000_candidates_and_refuses_2001() -> None:
    assert len(find_spans("a@b.co " * 2_000, no_time_limit)) == 2_000
    with pytest.raises(DomainError) as caught:
        find_spans("a@b.co " * 2_001, no_time_limit)

    assert caught.value.code is ErrorCode.PAYLOAD_TOO_LARGE


def test_finds_a_card_that_only_has_a_card_shape_without_the_email_beside_it() -> None:
    assert found("41111 11111 11111 1 5@example.com") == [
        (Kind.CARD, "41111 11111 11111 1"),
        (Kind.EMAIL, "5@example.com"),
    ]


def test_checks_the_time_before_every_round() -> None:
    checks: list[int] = []

    def stop_at_the_second_round() -> None:
        checks.append(1)
        if len(checks) == 2:
            raise TimeoutError

    with pytest.raises(TimeoutError):
        find_spans("a@example.com", stop_at_the_second_round)


def test_refuses_a_text_that_needs_too_many_rounds(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(text_scan, "MAX_ROUNDS", 1)

    with pytest.raises(DomainError) as caught:
        find_spans("a@example.com", no_time_limit)

    assert caught.value.code is ErrorCode.PAYLOAD_TOO_LARGE


def test_the_iban_built_for_these_tests_passes_its_own_check() -> None:
    assert passes_mod_97(iban_of("DE", "3704004405320130001"))
    assert iban_of("GB", IBAN[4:]) == IBAN
