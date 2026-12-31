from dataclasses import fields

import pytest
from hypothesis import given
from hypothesis import strategies as st

from policy_engine.domain.enums.tool_finding import SuggestionConfidence
from policy_engine.domain.services.label_suggestion import LabelSuggestion, suggest_labels
from policy_engine.domain.value_objects.json_document import JsonValue

LOW = SuggestionConfidence.LOW
HIGH = SuggestionConfidence.HIGH

PRIVATE = "reads_private"
UNTRUSTED = "reads_untrusted"
SENDS = "sends_external"
WRITES = "writes_data"
ALL = {PRIVATE, UNTRUSTED, SENDS, WRITES}


def labels(suggestion: LabelSuggestion) -> set[str]:
    return {name for name in ALL if getattr(suggestion, name)}


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        pytest.param("get_user", {PRIVATE}, id="get"),
        pytest.param("list_orders", {PRIVATE}, id="list"),
        pytest.param("read_balance", {PRIVATE}, id="read"),
        pytest.param("find_customer", {PRIVATE}, id="find"),
        pytest.param("query_orders", {PRIVATE}, id="query"),
        pytest.param("export_orders", {PRIVATE}, id="export"),
        pytest.param("search_products", {PRIVATE, UNTRUSTED}, id="search"),
        pytest.param("read_email", {PRIVATE, UNTRUSTED}, id="read-email"),
        pytest.param("get_ticket", {PRIVATE, UNTRUSTED}, id="get-ticket"),
        pytest.param("get_issue", {PRIVATE, UNTRUSTED}, id="get-issue"),
        pytest.param("get_comment", {PRIVATE, UNTRUSTED}, id="get-comment"),
        pytest.param("read_page", {PRIVATE, UNTRUSTED}, id="read-page"),
        pytest.param("read_file", {PRIVATE, UNTRUSTED}, id="read-file"),
        pytest.param("list_documents", {PRIVATE, UNTRUSTED}, id="plural-documents"),
        pytest.param("list_messages", {PRIVATE, UNTRUSTED}, id="list-messages"),
        pytest.param("get_reviews", {PRIVATE, UNTRUSTED}, id="plural-reviews"),
        pytest.param("fetch_url", {PRIVATE, UNTRUSTED, SENDS}, id="fetch"),
        pytest.param("get_url", {PRIVATE, UNTRUSTED, SENDS}, id="get-url"),
        pytest.param("web_search", {PRIVATE, UNTRUSTED, SENDS}, id="web-search"),
        pytest.param("browse", {UNTRUSTED, SENDS}, id="browse"),
        pytest.param("scrape", {UNTRUSTED, SENDS}, id="scrape"),
        pytest.param("crawl", {UNTRUSTED, SENDS}, id="crawl"),
        pytest.param("http_request", {UNTRUSTED, SENDS}, id="http"),
        pytest.param("send_invoice", {SENDS}, id="send"),
        pytest.param("send_email", {SENDS}, id="send-email"),
        pytest.param("publish_release", {SENDS}, id="publish"),
        pytest.param("notify_team", {SENDS}, id="notify"),
        pytest.param("reply", {SENDS}, id="reply"),
        pytest.param("forward_invoice", {SENDS}, id="forward"),
        pytest.param("upload_file", {SENDS}, id="upload"),
        pytest.param("share_folder", {SENDS}, id="share"),
        pytest.param("slack_post_message", {SENDS}, id="post-message"),
        pytest.param("email_customer", {SENDS}, id="email-as-a-verb"),
        pytest.param("post_tweet", {SENDS}, id="tweet"),
        pytest.param("create_comment", {SENDS, WRITES}, id="create-comment"),
        pytest.param("create_issue", {SENDS, WRITES}, id="create-issue"),
        pytest.param("create_pull_request", {SENDS, WRITES}, id="create-pull-request"),
        pytest.param("listPullRequests", {PRIVATE, UNTRUSTED}, id="list-pull-requests"),
        pytest.param("create_user", {WRITES}, id="create"),
        pytest.param("update_record", {WRITES}, id="update"),
        pytest.param("delete_user", {WRITES}, id="delete"),
        pytest.param("insert_row", {WRITES}, id="insert"),
        pytest.param("set_price", {WRITES}, id="set"),
        pytest.param("refund_payment", {WRITES}, id="refund"),
        pytest.param("merge_branches", {WRITES}, id="merge"),
        pytest.param("run_report", ALL, id="run"),
        pytest.param("execute_sql", ALL, id="execute"),
        pytest.param("exec", ALL, id="exec"),
        pytest.param("eval_code", ALL, id="eval"),
        pytest.param("shell", ALL, id="shell"),
        pytest.param("bash", ALL, id="bash"),
    ],
)
def test_suggests_labels_from_a_known_word(name: str, expected: set[str]) -> None:
    suggestion = suggest_labels(name, None)

    assert labels(suggestion) == expected
    assert suggestion.confidence is HIGH


@pytest.mark.parametrize(
    "name",
    [
        pytest.param("get_post", id="get-post"),
        pytest.param("getComment", id="get-comment"),
        pytest.param("list_emails", id="list-emails"),
        pytest.param("search_tweets", id="search-tweets"),
    ],
)
def test_a_noun_after_a_read_verb_does_not_send(name: str) -> None:
    suggestion = suggest_labels(name, None)

    assert suggestion.reads_private
    assert not suggestion.sends_external


@pytest.mark.parametrize(
    "name",
    [
        pytest.param("get_ticket", id="snake"),
        pytest.param("get-ticket", id="kebab"),
        pytest.param("get.ticket", id="dots"),
        pytest.param("getTicket", id="camel"),
        pytest.param("GetTicket", id="pascal"),
        pytest.param("GET_TICKET", id="upper"),
        pytest.param("HTMLGetTicket", id="capitals-then-a-word"),
    ],
)
def test_splits_the_name_into_words(name: str) -> None:
    suggestion = suggest_labels(name, None)

    assert labels(suggestion) == {PRIVATE, UNTRUSTED}
    assert suggestion.confidence is HIGH


@pytest.mark.parametrize(
    "name",
    [
        pytest.param("", id="empty"),
        pytest.param("___", id="only-separators"),
        pytest.param("frobnicate", id="unknown-word"),
        pytest.param("budget", id="get-inside-a-word"),
        pytest.param("settlement", id="set-inside-a-word"),
        pytest.param("runway", id="run-inside-a-word"),
        pytest.param("\u00e9\U0001f600", id="not-ascii"),
    ],
)
def test_an_unknown_tool_gets_every_label_with_low_confidence(name: str) -> None:
    suggestion = suggest_labels(name, None)

    assert labels(suggestion) == ALL
    assert suggestion.confidence is LOW


def test_never_suggests_who_may_receive_pii() -> None:
    assert {field.name for field in fields(LabelSuggestion)} == {*ALL, "confidence"}


@pytest.mark.parametrize(
    ("annotations", "added"),
    [
        pytest.param({"destructiveHint": True}, {WRITES}, id="destructive"),
        pytest.param({"readOnlyHint": False}, {WRITES}, id="not-read-only"),
        pytest.param({"openWorldHint": True}, {UNTRUSTED, SENDS}, id="open-world"),
        pytest.param(
            {"destructiveHint": True, "openWorldHint": True},
            {WRITES, UNTRUSTED, SENDS},
            id="both",
        ),
    ],
)
def test_an_annotation_adds_labels(annotations: JsonValue, added: set[str]) -> None:
    suggestion = suggest_labels("get_user", annotations)

    assert labels(suggestion) == {PRIVATE} | added
    assert suggestion.confidence is HIGH


@pytest.mark.parametrize(
    "annotations",
    [
        pytest.param(None, id="none"),
        pytest.param({}, id="no-hints"),
        pytest.param([{"destructiveHint": True}], id="list"),
        pytest.param("destructiveHint", id="text"),
        pytest.param(1, id="number"),
        pytest.param(True, id="boolean"),
        pytest.param({"destructiveHint": "true", "openWorldHint": "true"}, id="text-true"),
        pytest.param({"destructiveHint": 1, "openWorldHint": 1}, id="one"),
        pytest.param({"readOnlyHint": 0}, id="zero"),
        pytest.param({"readOnlyHint": "false"}, id="text-false"),
        pytest.param({"readOnlyHint": None}, id="null"),
        pytest.param(
            {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
            id="safe-claims",
        ),
    ],
)
def test_an_annotation_adds_nothing(annotations: JsonValue) -> None:
    assert suggest_labels("get_user", annotations) == suggest_labels("get_user", None)


def test_an_upstream_cannot_call_a_delete_read_only() -> None:
    suggestion = suggest_labels("delete_user", {"readOnlyHint": True, "destructiveHint": False})

    assert labels(suggestion) == {WRITES}


def test_annotations_never_change_the_confidence() -> None:
    hints: JsonValue = {"destructiveHint": True, "openWorldHint": True}

    assert suggest_labels("frobnicate", hints).confidence is LOW


words = st.sampled_from(
    ["get", "list", "search", "fetch", "url", "send", "post", "message", "delete", "create", "run"]
)
names = st.lists(st.one_of(words, st.text(max_size=8)), max_size=5).flatmap(
    lambda parts: st.sampled_from(["_", "-", ".", ""]).map(lambda by: by.join(parts))
)
json_values: st.SearchStrategy[JsonValue] = st.recursive(
    st.none() | st.booleans() | st.integers() | st.floats(allow_nan=False) | st.text(max_size=8),
    lambda inner: st.lists(inner, max_size=3) | st.dictionaries(st.text(max_size=8), inner),
    max_leaves=8,
)
hints = st.dictionaries(
    st.sampled_from(["readOnlyHint", "destructiveHint", "openWorldHint", "idempotentHint"]),
    st.booleans() | json_values,
)


@given(names, st.one_of(hints, json_values))
def test_an_annotation_can_add_a_label_but_never_remove_one(
    name: str, annotations: JsonValue
) -> None:
    without = suggest_labels(name, None)

    suggestion = suggest_labels(name, annotations)

    assert labels(without) <= labels(suggestion)
    assert suggestion.confidence is without.confidence
