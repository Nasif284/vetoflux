from itertools import product

import pytest

from policy_engine.domain.entities.tool_call import Session, ToolLabels
from policy_engine.domain.services.taint_check import TAINTED_SEND_KEY, is_tainted_send


def labels(*, sends_external: bool, reads: bool = False) -> ToolLabels:
    return ToolLabels(
        reads_private=reads,
        reads_untrusted=reads,
        sends_external=sends_external,
        writes_data=False,
        can_receive_pii=False,
    )


def test_blocks_when_the_flags_or_the_labels_are_unset() -> None:
    unset_labels = ToolLabels.from_request(
        reads_private=None,
        reads_untrusted=None,
        sends_external=None,
        writes_data=None,
        can_receive_pii=False,
    )
    unset_session = Session.from_request(session_id="", read_private=None, read_untrusted=None)

    assert is_tainted_send(unset_labels, unset_session)


@pytest.mark.parametrize(
    ("sends_external", "read_private", "read_untrusted"),
    list(product([False, True], repeat=3)),
    ids=[
        "nothing",
        "untrusted-only",
        "private-only",
        "both-flags-no-send",
        "send-only",
        "send-untrusted",
        "send-private",
        "all-three",
    ],
)
def test_does_not_block_with_only_one_of_the_two_flags(
    sends_external: bool, read_private: bool, read_untrusted: bool
) -> None:
    session = Session(id="s-1", read_private=read_private, read_untrusted=read_untrusted)

    is_blocked = is_tainted_send(labels(sends_external=sends_external), session)

    assert is_blocked is (sends_external and read_private and read_untrusted)


@pytest.mark.parametrize(
    ("read_private", "read_untrusted"),
    [(False, False), (True, False), (False, True)],
    ids=["clean", "private-only", "untrusted-only"],
)
def test_the_tools_own_read_labels_do_not_count(read_private: bool, read_untrusted: bool) -> None:
    session = Session(id="s-1", read_private=read_private, read_untrusted=read_untrusted)

    assert not is_tainted_send(labels(sends_external=True, reads=True), session)


def test_the_built_in_key_cannot_be_the_key_of_a_workspace_rule() -> None:
    assert TAINTED_SEND_KEY == "builtin:tainted-send"
