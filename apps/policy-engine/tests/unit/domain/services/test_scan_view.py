import unicodedata

import pytest
from hypothesis import given
from hypothesis import strategies as st

from policy_engine.domain.services.scan_view import ScanView


@pytest.mark.parametrize(
    "hidden",
    [
        pytest.param("\u200b", id="zero-width-space"),
        pytest.param("\u200d", id="zero-width-joiner"),
        pytest.param("\u00ad", id="soft-hyphen"),
        pytest.param("\u202e", id="bidi-override"),
        pytest.param("\u2066", id="bidi-isolate"),
        pytest.param("\U000e0041", id="tag-character"),
        pytest.param("\u0301", id="combining-mark"),
        pytest.param("\ufe0f", id="variation-selector"),
        pytest.param("\u20e3", id="enclosing-keycap"),
    ],
)
def test_drops_invisible_characters(hidden: str) -> None:
    view = ScanView.of(f"{hidden}41{hidden}{hidden}11{hidden}")

    assert view.text == "4111"


@pytest.mark.parametrize(
    ("character", "expected"),
    [
        pytest.param("\uff14", "4", id="full-width-digit"),
        pytest.param("\u0664", "4", id="arabic-indic-digit"),
        pytest.param("\u096a", "4", id="devanagari-digit"),
        pytest.param("\U0001d7d2", "4", id="mathematical-digit"),
        pytest.param("\uff21", "A", id="full-width-letter"),
        pytest.param("\uff20", "@", id="full-width-at"),
        pytest.param("\uff0e", ".", id="full-width-full-stop"),
        pytest.param("\u00a0", " ", id="no-break-space"),
        pytest.param("\u2010", "-", id="hyphen"),
        pytest.param("\u2011", "-", id="non-breaking-hyphen"),
        pytest.param("\u2013", "-", id="en-dash"),
        pytest.param("\u2014", "-", id="em-dash"),
        pytest.param("\u2212", "-", id="minus-sign"),
        pytest.param("\uff0d", "-", id="full-width-hyphen-minus"),
    ],
)
def test_reads_a_look_alike_as_its_ascii_character(character: str, expected: str) -> None:
    assert ScanView.of(f"a{character}b").text == f"a{expected}b"


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("é", id="precomposed-letter"),
        pytest.param("ह", id="devanagari-letter"),
        pytest.param("…", id="ellipsis-is-three-characters"),
        pytest.param("ﬁ", id="ligature-is-two-characters"),
        pytest.param("😀𠀀", id="supplementary-characters"),
        pytest.param("", id="empty"),
    ],
)
def test_leaves_everything_else(text: str) -> None:
    assert ScanView.of(text).text == text


@pytest.mark.parametrize(
    ("text", "view_range", "original_range"),
    [
        pytest.param("abc", (1, 3), (1, 3), id="ascii"),
        pytest.param("a\u200bb", (0, 2), (0, 3), id="dropped-inside"),
        pytest.param("a\u200bb", (1, 2), (2, 3), id="dropped-before"),
        pytest.param("\u200b\u200bab", (0, 2), (2, 4), id="dropped-at-the-start"),
        pytest.param("e\u0301x@y", (0, 4), (0, 5), id="combining-mark-inside"),
        pytest.param("😀\uff14\u200b\uff11", (1, 3), (1, 4), id="code-points-not-utf-16"),
    ],
)
def test_maps_a_range_back_to_the_original(
    text: str, view_range: tuple[int, int], original_range: tuple[int, int]
) -> None:
    assert ScanView.of(text).original_range(*view_range) == original_range


@given(st.text(st.characters(max_codepoint=127)))
def test_pure_ascii_text_is_unchanged(text: str) -> None:
    view = ScanView.of(text)

    assert view.text == text
    if text:
        assert view.original_range(0, len(text)) == (0, len(text))


mixed = st.text(st.sampled_from("a4 -@\u200b\u0301\ufe0f\uff14\u0664\u2013é😀\U000e0041"))


@given(mixed, st.data())
def test_the_original_range_reads_as_the_same_part_of_the_view(
    text: str, data: st.DataObject
) -> None:
    view = ScanView.of(text)
    if not view.text:
        return
    start = data.draw(st.integers(0, len(view.text) - 1))
    end = data.draw(st.integers(start + 1, len(view.text)))

    original_start, original_end = view.original_range(start, end)

    assert 0 <= original_start < original_end <= len(text)
    assert ScanView.of(text[original_start:original_end]).text == view.text[start:end]
    assert unicodedata.category(text[original_start]) not in ("Cf", "Mn", "Me")
