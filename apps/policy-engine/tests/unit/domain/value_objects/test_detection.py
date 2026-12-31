import dataclasses

import pytest

from policy_engine.domain.enums.detection_kind import DetectionKind, DetectionTarget
from policy_engine.domain.value_objects.detection import Detection, Span

PLANTED = "/planted@example.com/0"


def detection() -> Detection:
    return Detection(DetectionKind.EMAIL, PLANTED, DetectionTarget.STRING, 3, 9)


def test_repr_and_str_never_show_the_pointer() -> None:
    shown = f"{detection()!r} {detection()} {[detection()]}"

    assert "planted" not in shown


def test_a_detection_cannot_be_changed() -> None:
    value = detection()
    field = dataclasses.fields(value)[1].name

    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(value, field, "/other")


def test_holds_its_five_fields_and_compares_by_value() -> None:
    value = detection()

    assert (value.kind, value.json_pointer, value.target, value.start, value.end) == (
        DetectionKind.EMAIL,
        PLANTED,
        DetectionTarget.STRING,
        3,
        9,
    )
    assert value == detection()
    assert value != dataclasses.replace(value, json_pointer="/other")


def test_a_span_is_a_named_triple() -> None:
    span = Span(DetectionKind.CARD, 1, 20)
    kind, start, end = span

    assert (kind, start, end) == (span.kind, span.start, span.end) == (DetectionKind.CARD, 1, 20)
