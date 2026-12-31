import pytest

from policy_engine.domain.entities.tool_call import Session, ToolLabels

RISK_LABELS = ["reads_private", "reads_untrusted", "sends_external", "writes_data"]
FLAGS = ["read_private", "read_untrusted"]


def labels_from(values: dict[str, bool | None], *, can_receive_pii: bool = False) -> ToolLabels:
    return ToolLabels.from_request(
        reads_private=values["reads_private"],
        reads_untrusted=values["reads_untrusted"],
        sends_external=values["sends_external"],
        writes_data=values["writes_data"],
        can_receive_pii=can_receive_pii,
    )


@pytest.mark.parametrize("unset", RISK_LABELS)
def test_an_unset_label_is_true_and_leaves_the_others(unset: str) -> None:
    values: dict[str, bool | None] = dict.fromkeys(RISK_LABELS, False)
    values[unset] = None

    labels = labels_from(values)

    assert {name: getattr(labels, name) for name in RISK_LABELS} == {
        name: name == unset for name in RISK_LABELS
    }


@pytest.mark.parametrize("value", [False, True], ids=["false", "true"])
def test_a_set_label_is_kept(value: bool) -> None:
    labels = labels_from(dict.fromkeys(RISK_LABELS, value), can_receive_pii=value)

    assert labels == ToolLabels(
        reads_private=value,
        reads_untrusted=value,
        sends_external=value,
        writes_data=value,
        can_receive_pii=value,
    )


@pytest.mark.parametrize("unset", FLAGS)
def test_an_unset_flag_is_true_and_leaves_the_other(unset: str) -> None:
    values: dict[str, bool | None] = dict.fromkeys(FLAGS, False)
    values[unset] = None

    session = Session.from_request(
        session_id="s-1",
        read_private=values["read_private"],
        read_untrusted=values["read_untrusted"],
    )

    assert session == Session(
        id="s-1",
        read_private=unset == "read_private",
        read_untrusted=unset == "read_untrusted",
    )


@pytest.mark.parametrize("value", [False, True], ids=["false", "true"])
def test_a_set_flag_is_kept(value: bool) -> None:
    session = Session.from_request(session_id="", read_private=value, read_untrusted=value)

    assert session == Session(id="", read_private=value, read_untrusted=value)
