import json
from collections.abc import Callable

import pytest

from policy_engine.domain.value_objects.masked_text import MaskedText

MASKED = "Write to [EMAIL_1]"
ORIGINAL = "Write to planted@example.com"


def masked_text() -> MaskedText:
    return MaskedText(MASKED, ORIGINAL)


@pytest.mark.parametrize(
    "show",
    [
        pytest.param(repr, id="repr"),
        pytest.param(str, id="str"),
        pytest.param(format, id="format"),
        pytest.param(lambda text: f"{text} {text!r} {text:>40}", id="f-string"),
        pytest.param(lambda text: "%s %r" % (text, text), id="percent"),  # noqa: UP031
        pytest.param(lambda text: repr({"a": [text]}), id="inside-a-container"),
        pytest.param(json.dumps, id="json"),
        pytest.param(lambda text: json.dumps({text: text}), id="json-key-and-value"),
        pytest.param(lambda text: str(getattr(text, "__dict__", {})), id="instance-dict"),
    ],
)
def test_never_shows_the_original(show: Callable[[MaskedText], str]) -> None:
    assert "planted" not in show(masked_text())


@pytest.mark.parametrize(
    "derive",
    [
        pytest.param(lambda text: text + "!", id="added-on-the-left"),
        pytest.param(lambda text: "!" + text, id="added-on-the-right"),
        pytest.param(lambda text: text + text, id="added-to-itself"),
        pytest.param(lambda text: text + "", id="added-to-empty"),
        pytest.param(lambda text: text[:], id="full-slice"),
        pytest.param(lambda text: text[1:], id="slice"),
        pytest.param(lambda text: text.lower(), id="lower"),
        pytest.param(lambda text: text.strip(), id="strip"),
        pytest.param(lambda text: "".join([text]), id="join"),
        pytest.param(str, id="str"),
    ],
)
def test_a_derived_string_is_a_plain_str_without_the_original(
    derive: Callable[[MaskedText], str],
) -> None:
    derived = derive(masked_text())

    assert type(derived) is str
    assert not hasattr(derived, "original")
    assert "planted" not in derived


def test_is_a_str_equal_to_the_masked_text_that_remembers_the_original() -> None:
    value = masked_text()

    assert isinstance(value, str)
    assert value == MASKED
    assert value != ORIGINAL
    assert hash(value) == hash(MASKED)
    assert value.original == ORIGINAL
