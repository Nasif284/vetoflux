import pytest

from policy_engine.domain.enums.detection_kind import DetectionTarget
from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.services.json_places import (
    MAX_POINTER_CHARACTERS,
    Path,
    Place,
    Pointers,
    places_in,
)

KEY = DetectionTarget.OBJECT_KEY
STRING = DetectionTarget.STRING
NUMBER = DetectionTarget.NUMBER


def refused(pointers: Pointers, path: Path, findings: int) -> None:
    with pytest.raises(DomainError) as caught:
        pointers.to(path, findings)
    assert caught.value.code == ErrorCode.PAYLOAD_TOO_LARGE


@pytest.mark.parametrize(
    ("path", "pointer"),
    [
        pytest.param(None, "", id="top"),
        pytest.param((None, "a"), "/a", id="member"),
        pytest.param((((None, "a"), 0), "b"), "/a/0/b", id="nested"),
        pytest.param((None, ""), "/", id="empty-key"),
        pytest.param((None, "a/b~c"), "/a~1b~0c", id="escaped"),
        pytest.param((None, "~1"), "/~01", id="looks-escaped"),
    ],
)
def test_gives_the_rfc_6901_pointer(path: Path, pointer: str) -> None:
    assert Pointers(10).to(path, 1) == pointer


def test_counts_the_findings_of_all_calls_together() -> None:
    pointers = Pointers(3)
    pointers.to((None, "a"), 2)
    pointers.to((None, "b"), 1)

    refused(pointers, (None, "c"), 1)


def test_refuses_more_findings_than_allowed_in_one_call() -> None:
    refused(Pointers(3), None, 4)


def test_accepts_exactly_the_largest_number_of_pointer_characters() -> None:
    path = (None, "k" * 999)
    pointers = Pointers(10_000)

    pointers.to(path, MAX_POINTER_CHARACTERS // 1_000 - 1)
    pointers.to(path, 1)

    refused(pointers, (None, "a"), 1)


def test_refuses_pointer_characters_over_the_limit_in_one_call() -> None:
    refused(Pointers(10_000), (None, "k" * 999), MAX_POINTER_CHARACTERS // 1_000 + 1)


def test_the_limit_of_pointer_characters_is_a_million() -> None:
    assert MAX_POINTER_CHARACTERS == 1_000_000


def test_gives_every_key_string_and_number_in_document_order() -> None:
    places = list(places_in({"a": "x", "b": [1, {"c": 2.5}, "y"], "d": {}}))

    a, b = (None, "a"), (None, "b")
    assert places == [
        Place(a, KEY, "a"),
        Place(a, STRING, "x"),
        Place(b, KEY, "b"),
        Place((b, 0), NUMBER, 1),
        Place(((b, 1), "c"), KEY, "c"),
        Place(((b, 1), "c"), NUMBER, 2.5),
        Place((b, 2), STRING, "y"),
        Place((None, "d"), KEY, "d"),
    ]


def test_leaves_out_booleans_and_nulls() -> None:
    places = list(places_in({"a": True, "b": [False, None], "c": None}))

    assert [(place.target, place.value) for place in places] == [
        (KEY, "a"),
        (KEY, "b"),
        (KEY, "c"),
    ]


def test_an_empty_object_has_no_places() -> None:
    assert list(places_in({})) == []
