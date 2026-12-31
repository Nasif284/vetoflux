import copy
import dataclasses

import pytest

from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.services.argument_scan import scan_arguments
from policy_engine.domain.services.checksums import passes_verhoeff
from policy_engine.domain.value_objects.detection import Detection
from policy_engine.domain.value_objects.json_document import JsonValue

Kind = DetectionKind
EMAIL = "a@example.com"
OTHER = "b@example.com"
CARD = 4111111111111111
AADHAAR = next("23456789012" + d for d in "0123456789" if passes_verhoeff("23456789012" + d))


def no_time_limit() -> None:
    pass


def in_string(pointer: str, start: int, end: int, kind: Kind = Kind.EMAIL) -> Detection:
    return Detection(kind, pointer, DetectionTarget.STRING, start, end)


@pytest.mark.parametrize(
    "root",
    [
        pytest.param({"a": [EMAIL] * 251}, id="251-in-values"),
        pytest.param({"a": " ".join([EMAIL] * 251)}, id="251-in-one-string"),
        pytest.param({"a": [CARD] * 125, "b": [EMAIL] * 126}, id="251-with-numbers"),
        pytest.param({"k" * 200_000: [EMAIL] * 100}, id="pointers-over-a-million-characters"),
    ],
)
def test_refuses_too_many_findings_instead_of_returning_some(
    root: dict[str, JsonValue],
) -> None:
    with pytest.raises(DomainError) as caught:
        scan_arguments(root, no_time_limit)

    assert caught.value.code is ErrorCode.PAYLOAD_TOO_LARGE


@pytest.mark.parametrize(
    "root",
    [
        pytest.param({"a": [EMAIL] * 250}, id="250-findings"),
        pytest.param({"k" * 1_000: [EMAIL] * 100}, id="long-pointers-under-the-limit"),
    ],
)
def test_accepts_findings_within_the_limits(root: dict[str, JsonValue]) -> None:
    (values,) = root.values()
    assert isinstance(values, list)

    assert len(scan_arguments(root, no_time_limit).detections) == len(values)


def test_does_not_change_the_input() -> None:
    root: dict[str, JsonValue] = {EMAIL: [EMAIL, {"card": CARD}], "n": None}
    before = copy.deepcopy(root)

    scan_arguments(root, no_time_limit)

    assert root == before
    values = root[EMAIL]
    assert isinstance(values, list)
    assert type(values[0]) is str


def test_finds_nothing_in_numbers_booleans_and_null() -> None:
    root: dict[str, JsonValue] = {"i": 42, "f": 1.5, "t": True, "z": False, "n": None, "h": 1e300}

    result = scan_arguments(root, no_time_limit)

    assert result.detections == ()
    assert result.kinds == frozenset()


def test_reports_every_place_also_when_a_value_comes_twice() -> None:
    secret = "sk" + "-" + "a1" * 12
    root: dict[str, JsonValue] = {
        "a": f"{EMAIL} and ABCPE1234F",
        "b": [OTHER, EMAIL, secret],
        "c": {"d": OTHER},
    }

    result = scan_arguments(root, no_time_limit)

    assert [(found.kind, found.json_pointer) for found in result.detections] == [
        (Kind.EMAIL, "/a"),
        (Kind.IN_PAN, "/a"),
        (Kind.EMAIL, "/b/0"),
        (Kind.EMAIL, "/b/1"),
        (Kind.SECRET, "/b/2"),
        (Kind.EMAIL, "/c/d"),
    ]
    assert result.kinds == {Kind.EMAIL, Kind.IN_PAN, Kind.SECRET}


@pytest.mark.parametrize(
    ("number", "kind"),
    [
        pytest.param(CARD, Kind.CARD, id="card"),
        pytest.param(float(CARD), Kind.CARD, id="card-as-a-whole-float"),
        pytest.param(int(AADHAAR), Kind.IN_AADHAAR, id="aadhaar"),
    ],
)
def test_finds_a_card_or_aadhaar_number_sent_as_a_number(number: int | float, kind: Kind) -> None:
    result = scan_arguments({"n": [number]}, no_time_limit)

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
def test_finds_nothing_in_other_numbers(number: int) -> None:
    result = scan_arguments({"n": number}, no_time_limit)

    assert result.detections == ()


@pytest.mark.parametrize(
    ("root", "detection"),
    [
        pytest.param(
            {EMAIL: 1},
            Detection(Kind.EMAIL, f"/{EMAIL}", DetectionTarget.OBJECT_KEY, 0, 13),
            id="top-level",
        ),
        pytest.param(
            {"x/y~z": [{f"😀 {EMAIL}": None}]},
            Detection(Kind.EMAIL, f"/x~1y~0z/0/😀 {EMAIL}", DetectionTarget.OBJECT_KEY, 3, 16),
            id="nested-with-escapes-and-utf-16",
        ),
    ],
)
def test_reports_keys_as_keys(root: dict[str, JsonValue], detection: Detection) -> None:
    result = scan_arguments(root, no_time_limit)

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
    assert scan_arguments(root, no_time_limit).detections == (in_string(pointer, 0, 13),)


def test_ranges_are_utf_16_code_units_of_the_original() -> None:
    result = scan_arguments({"n": f"😀 {EMAIL} 𠀀 {OTHER}"}, no_time_limit)

    assert set(result.detections) == {in_string("/n", 3, 16), in_string("/n", 20, 33)}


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
    result = scan_arguments(root, no_time_limit)

    assert result.kinds == kinds
    assert result.detections == ()


def test_a_private_key_without_an_end_leaves_the_next_values_alone() -> None:
    key = "-----BEGIN " + "PRIVATE" + " KEY-----\nMIIB"

    result = scan_arguments({"a": key, "b": "plain", "c": f"to {EMAIL}"}, no_time_limit)

    assert [found.json_pointer for found in result.detections] == ["/a", "/c"]


def test_repr_of_the_result_never_shows_a_found_value() -> None:
    result = scan_arguments({"planted@example.com": "planted@example.com"}, no_time_limit)

    assert "planted" not in f"{result!r} {result}"


def test_the_result_cannot_be_changed() -> None:
    result = scan_arguments({}, no_time_limit)
    field = dataclasses.fields(result)[0].name

    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(result, field, ())
