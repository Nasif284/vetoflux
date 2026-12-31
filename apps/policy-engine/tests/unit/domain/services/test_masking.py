import copy
import dataclasses
import re

import pytest

from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.services.checksums import passes_verhoeff
from policy_engine.domain.services.masking import mask_arguments
from policy_engine.domain.value_objects.detection import Detection
from policy_engine.domain.value_objects.json_document import JsonValue
from policy_engine.domain.value_objects.masked_text import MaskedText

Kind = DetectionKind
EMAIL = "a@example.com"
OTHER = "b@example.com"
CARD = 4111111111111111
AADHAAR = next("23456789012" + d for d in "0123456789" if passes_verhoeff("23456789012" + d))


def text_at(value: JsonValue, *path: str | int) -> MaskedText:
    for step in path:
        if isinstance(step, str):
            assert isinstance(value, dict)
            value = value[step]
        else:
            assert isinstance(value, list)
            value = value[step]
    assert isinstance(value, MaskedText)
    return value


def in_string(pointer: str, start: int, end: int, kind: Kind = Kind.EMAIL) -> Detection:
    return Detection(kind, pointer, DetectionTarget.STRING, start, end)


@pytest.mark.parametrize(
    "root",
    [
        pytest.param({"a": [EMAIL] * 1001}, id="1001-in-values"),
        pytest.param({"a": " ".join([EMAIL] * 1001)}, id="1001-in-one-string"),
        pytest.param({"a": [CARD] * 500, "b": [EMAIL] * 501}, id="1001-with-numbers"),
        pytest.param({"k" * 200_000: [EMAIL] * 100}, id="pointers-over-a-million-characters"),
    ],
)
def test_refuses_too_many_findings_instead_of_returning_some(
    root: dict[str, JsonValue],
) -> None:
    with pytest.raises(DomainError) as caught:
        mask_arguments(root)

    assert caught.value.code is ErrorCode.PAYLOAD_TOO_LARGE


@pytest.mark.parametrize(
    "root",
    [
        pytest.param({"a": [EMAIL] * 1000}, id="1000-findings"),
        pytest.param({"k" * 1_000: [EMAIL] * 100}, id="long-pointers-under-the-limit"),
    ],
)
def test_accepts_findings_within_the_limits(root: dict[str, JsonValue]) -> None:
    (values,) = root.values()
    assert isinstance(values, list)

    assert len(mask_arguments(root).detections) == len(values)


def test_does_not_change_the_input() -> None:
    root: dict[str, JsonValue] = {EMAIL: [EMAIL, {"card": CARD}], "n": None}
    before = copy.deepcopy(root)

    mask_arguments(root)

    assert root == before
    values = root[EMAIL]
    assert isinstance(values, list)
    assert type(values[0]) is str


def test_every_string_in_the_copy_remembers_its_original() -> None:
    root: dict[str, JsonValue] = {"a": "nothing here", "b": [{"c": f"to {EMAIL}"}], "d": ""}

    masked = mask_arguments(root).root

    assert (text_at(masked, "a"), text_at(masked, "a").original) == ("nothing here",) * 2
    assert text_at(masked, "b", 0, "c") == "to [EMAIL_1]"
    assert text_at(masked, "b", 0, "c").original == f"to {EMAIL}"
    assert text_at(masked, "d").original == ""


def test_numbers_booleans_and_null_stay() -> None:
    root: dict[str, JsonValue] = {"i": 42, "f": 1.5, "t": True, "z": False, "n": None, "h": 1e300}

    result = mask_arguments(root)

    assert result.root == root
    assert [type(value) for value in result.root.values()] == [type(v) for v in root.values()]
    assert result.detections == ()
    assert result.kinds == frozenset()


def test_numbers_each_kind_and_gives_the_same_value_the_same_placeholder() -> None:
    secret = "sk" + "-" + "a1" * 12
    root: dict[str, JsonValue] = {
        "a": f"{EMAIL} and ABCPE1234F",
        "b": [OTHER, EMAIL, secret],
        "c": {"d": OTHER},
    }

    result = mask_arguments(root)

    assert result.root == {
        "a": "[EMAIL_1] and [IN_PAN_1]",
        "b": ["[EMAIL_2]", "[EMAIL_1]", "[SECRET_1]"],
        "c": {"d": "[EMAIL_2]"},
    }
    assert result.kinds == {Kind.EMAIL, Kind.IN_PAN, Kind.SECRET}
    assert len(result.detections) == 6


@pytest.mark.parametrize(
    "root",
    [
        pytest.param({"old": "[EMAIL_1]", "new": EMAIL}, id="before"),
        pytest.param({"new": EMAIL, "old": "see [EMAIL_1] above"}, id="after-inside-a-string"),
        pytest.param({"new": EMAIL, "old": {"[EMAIL_1]": 1}}, id="in-a-key"),
    ],
)
def test_never_reuses_a_placeholder_that_is_already_there(root: dict[str, JsonValue]) -> None:
    placeholder = text_at(mask_arguments(root).root, "new")

    assert re.fullmatch(r"\[EMAIL_\d+\]", placeholder)
    assert placeholder != "[EMAIL_1]"


def test_a_key_never_merges_with_a_placeholder_key() -> None:
    result = mask_arguments({"[EMAIL_1]": 1, EMAIL: 2})

    assert len(result.root) == 2
    assert result.root["[EMAIL_1]"] == 1


@pytest.mark.parametrize(
    ("number", "kind"),
    [
        pytest.param(CARD, Kind.CARD, id="card"),
        pytest.param(float(CARD), Kind.CARD, id="card-as-a-whole-float"),
        pytest.param(int(AADHAAR), Kind.IN_AADHAAR, id="aadhaar"),
    ],
)
def test_masks_a_card_or_aadhaar_number_sent_as_a_number(number: int | float, kind: Kind) -> None:
    result = mask_arguments({"n": [number]})

    assert result.root == {"n": [f"[{kind.name}_1]"]}
    assert result.detections == (Detection(kind, "/n/0", DetectionTarget.NUMBER, 0, 0),)
    assert result.kinds == {kind}


@pytest.mark.parametrize(
    "number",
    [
        pytest.param(9876543210, id="phone"),
        pytest.param(919876543210, id="phone-with-country-code"),
        pytest.param(CARD + 1, id="wrong-luhn"),
        pytest.param(1767139200000, id="millisecond-timestamp"),
        pytest.param(True, id="boolean"),
    ],
)
def test_leaves_other_numbers(number: int) -> None:
    result = mask_arguments({"n": number})

    assert result.root["n"] is number
    assert result.detections == ()


@pytest.mark.parametrize(
    ("root", "masked", "detection"),
    [
        pytest.param(
            {EMAIL: 1},
            {"[EMAIL_1]": 1},
            Detection(Kind.EMAIL, f"/{EMAIL}", DetectionTarget.OBJECT_KEY, 0, 13),
            id="top-level",
        ),
        pytest.param(
            {"x/y~z": [{f"😀 {EMAIL}": None}]},
            {"x/y~z": [{"😀 [EMAIL_1]": None}]},
            Detection(Kind.EMAIL, f"/x~1y~0z/0/😀 {EMAIL}", DetectionTarget.OBJECT_KEY, 3, 16),
            id="nested-with-escapes-and-utf-16",
        ),
    ],
)
def test_masks_keys_and_reports_them_as_keys(
    root: dict[str, JsonValue], masked: dict[str, JsonValue], detection: Detection
) -> None:
    result = mask_arguments(root)

    assert result.root == masked
    assert result.detections == (detection,)
    assert result.kinds == {Kind.EMAIL}


@pytest.mark.parametrize(
    ("root", "pointer"),
    [
        pytest.param({"a": EMAIL}, "/a", id="member"),
        pytest.param({"a": [0, {"b": EMAIL}]}, "/a/1/b", id="array-index"),
        pytest.param({"a/b": {"c~d": EMAIL}}, "/a~1b/c~0d", id="escaped"),
        pytest.param({"~1": EMAIL}, "/~01", id="tilde-before-one"),
        pytest.param({"": EMAIL}, "/", id="empty-key"),
    ],
)
def test_names_the_place_with_a_json_pointer(root: dict[str, JsonValue], pointer: str) -> None:
    assert mask_arguments(root).detections == (in_string(pointer, 0, 13),)


def test_ranges_are_utf_16_code_units_of_the_original() -> None:
    result = mask_arguments({"n": f"😀 {EMAIL} 𠀀 {OTHER}"})

    assert set(result.detections) == {in_string("/n", 3, 16), in_string("/n", 20, 33)}
    assert result.root["n"] == "😀 [EMAIL_1] 𠀀 [EMAIL_2]"


@pytest.mark.parametrize(
    ("root", "kinds"),
    [
        pytest.param({"a": "[CARD_7]"}, {Kind.CARD}, id="value"),
        pytest.param({"[IN_PAN_1]": 1}, {Kind.IN_PAN}, id="key"),
        pytest.param({"a": ["x [SECRET_12] y [EMAIL_1]"]}, {Kind.SECRET, Kind.EMAIL}, id="two"),
        pytest.param({"a": "[NOPE_1] [CARD_] [CARD]"}, set(), id="not-placeholders"),
    ],
)
def test_a_placeholder_already_in_the_arguments_counts_as_its_kind(
    root: dict[str, JsonValue], kinds: set[Kind]
) -> None:
    result = mask_arguments(root)

    assert result.kinds == kinds
    assert result.detections == ()
    assert result.root == root


def test_a_private_key_without_an_end_leaves_the_next_values_alone() -> None:
    key = "-----BEGIN " + "PRIVATE" + " KEY-----\nMIIB"

    result = mask_arguments({"a": key, "b": "plain", "c": f"to {EMAIL}"})

    assert result.root == {"a": "[SECRET_1]", "b": "plain", "c": "to [EMAIL_1]"}
    assert len(result.detections) == 2


def test_repr_of_the_result_never_shows_a_found_value() -> None:
    result = mask_arguments({"planted@example.com": "planted@example.com"})

    assert "planted" not in f"{result!r} {result}"


def test_the_result_cannot_be_given_another_root() -> None:
    result = mask_arguments({})
    field = dataclasses.fields(result)[0].name

    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(result, field, {})
