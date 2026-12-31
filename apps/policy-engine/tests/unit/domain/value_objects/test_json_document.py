import dataclasses
import json
import struct
import time
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from policy_engine.domain.errors.domain_error import DomainError, ErrorCode
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.value_objects.json_document import (
    ARGUMENT_LIMITS,
    JsonDocument,
    JsonLimits,
)

MAX_BYTES = 256 * 1024
MAX_VALUES = 10_000
MAX_DEPTH = 100
MAX_SAFE_INTEGER = 2**53 - 1
VECTORS = json.loads(
    (Path(__file__).parents[3] / "vectors" / "json-from-javascript.json").read_text("utf-8")
)


def parse(data: bytes) -> JsonDocument:
    return JsonDocument.parse(data, ARGUMENT_LIMITS)


def refusal(data: bytes, limits: JsonLimits = ARGUMENT_LIMITS) -> DomainError:
    with pytest.raises(DomainError) as caught:
        JsonDocument.parse(data, limits)
    error = caught.value
    # Security: the parser's own exception holds the whole text, so it must not travel along.
    assert error.__cause__ is None
    assert error.__context__ is None
    return error


def assert_invalid(data: bytes) -> None:
    error = refusal(data)

    assert error.code is ErrorCode.VALIDATION_FAILED
    assert error.message == PolicyEngineErrors.validation_failed().message


def assert_too_large(data: bytes, limits: JsonLimits = ARGUMENT_LIMITS) -> None:
    error = refusal(data, limits)

    assert error.code is ErrorCode.PAYLOAD_TOO_LARGE
    assert error.message == PolicyEngineErrors.payload_too_large().message


def of_bytes(size: int) -> bytes:
    return b'{"a":"' + b"x" * (size - 8) + b'"}'


def of_values(count: int) -> bytes:
    # The count is 1, plus the two opening brackets, plus one per comma.
    return b'{"a":[' + b",".join([b"0"] * (count - 2)) + b"]}"


def of_depth(depth: int) -> bytes:
    return b'{"a":' + b"[" * (depth - 1) + b"]" * (depth - 1) + b"}"


def test_the_argument_limits_are_those_of_the_spec() -> None:
    expected = JsonLimits(max_bytes=MAX_BYTES, max_values=MAX_VALUES, max_depth=MAX_DEPTH)

    assert ARGUMENT_LIMITS == expected


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(of_bytes(MAX_BYTES + 1), id="one-byte-too-many"),
        pytest.param(of_bytes(257 * 1024), id="257-kib"),
        pytest.param(
            b'{"a":"' + "é".encode() * (MAX_BYTES // 2) + b'"}', id="bytes-not-characters"
        ),
        pytest.param(of_values(MAX_VALUES + 1), id="10001-values"),
        pytest.param(
            b"{" + b",".join(b'"%d":0' % i for i in range(MAX_VALUES)) + b"}", id="10001-members"
        ),
        pytest.param(b"[" + b"{}," * MAX_VALUES + b"{}]", id="too-many-empty-objects"),
        pytest.param(of_depth(MAX_DEPTH + 1), id="101-levels"),
        pytest.param(b'{"a":' * 101 + b"0" + b"}" * 101, id="101-nested-objects"),
        pytest.param(b"[" * 101, id="101-unclosed-brackets"),
        pytest.param(b"[" * 100_000, id="far-past-the-recursion-limit"),
    ],
)
def test_refuses_text_over_a_limit(data: bytes) -> None:
    assert_too_large(data)


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(of_bytes(MAX_BYTES), id="256-kib"),
        pytest.param(of_values(MAX_VALUES), id="10000-values"),
        pytest.param(of_depth(MAX_DEPTH), id="100-levels"),
    ],
)
def test_accepts_text_exactly_at_a_limit(data: bytes) -> None:
    assert parse(data).root == json.loads(data)


@pytest.mark.parametrize(
    "limits",
    [
        pytest.param(JsonLimits(max_bytes=12, max_values=100, max_depth=100), id="bytes"),
        pytest.param(JsonLimits(max_bytes=100, max_values=3, max_depth=100), id="values"),
        pytest.param(JsonLimits(max_bytes=100, max_values=100, max_depth=1), id="depth"),
    ],
)
def test_uses_the_limits_it_is_given(limits: JsonLimits) -> None:
    assert_too_large(b'{"a":[1,2,3]}', limits)


@pytest.mark.parametrize(
    "value",
    [
        pytest.param("[{" * 200, id="brackets"),
        pytest.param("," * 20_000, id="commas"),
        pytest.param('"' + ",[" * 10_000, id="after-an-escaped-quote"),
        pytest.param("\\", id="ends-in-a-backslash"),
    ],
)
def test_does_not_count_what_is_inside_a_string(value: str) -> None:
    expected = {value: value, "after": [1, 2]}

    assert parse(json.dumps(expected).encode()).root == expected


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(b'{"a":"\xff"}', id="invalid-utf-8"),
        pytest.param(b'{"a":"\xc0\xaf"}', id="overlong-utf-8"),
        pytest.param(b'{"a":"\xed\xa0\x80"}', id="raw-encoded-surrogate"),
        pytest.param('{"a":1}'.encode("utf-16"), id="utf-16-with-bom"),
        pytest.param('{"a":1}'.encode("utf-16-le"), id="utf-16-le"),
        pytest.param('{"a":1}'.encode("utf-16-be"), id="utf-16-be"),
        pytest.param(b'\xef\xbb\xbf{"a":1}', id="utf-8-bom"),
    ],
)
def test_refuses_bytes_that_are_not_plain_utf_8(data: bytes) -> None:
    assert_invalid(data)


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(b"", id="empty"),
        pytest.param(b"  \n", id="only-spaces"),
        pytest.param(b"[]", id="array"),
        pytest.param(b'[{"a":1}]', id="array-of-objects"),
        pytest.param(b'"a"', id="string"),
        pytest.param(b"1", id="number"),
        pytest.param(b"true", id="boolean"),
        pytest.param(b"null", id="null"),
        pytest.param(b"{", id="unclosed-object"),
        pytest.param(b'{"a":"b}', id="unclosed-string"),
        pytest.param(b"{} x", id="trailing-text"),
        pytest.param(b"{}{}", id="second-object"),
        pytest.param(b"{}]", id="extra-bracket"),
        pytest.param(b"{}\x00", id="trailing-nul"),
        pytest.param(b'{"a":1,}', id="trailing-comma-in-object"),
        pytest.param(b'{"a":[1,]}', id="trailing-comma-in-array"),
        pytest.param(b'{"a":1 /* b */}', id="block-comment"),
        pytest.param(b'{"a":1} // b', id="line-comment"),
        pytest.param(b"{'a':1}", id="single-quotes"),
        pytest.param(b"{a:1}", id="bare-key"),
    ],
)
def test_refuses_text_that_is_not_one_json_object(data: bytes) -> None:
    assert_invalid(data)


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(b'{"a":1,"a":2}', id="top-level"),
        pytest.param(b'{"a":1,"a":1}', id="same-value"),
        pytest.param(b'{"o":{"a":1,"a":2}}', id="nested"),
        pytest.param(b'{"l":[0,{"o":{"a":1,"a":2}}]}', id="inside-an-array"),
        pytest.param(b'{"a":1,"\\u0061":2}', id="escaped-spelling"),
        pytest.param('{"😀":1,"\\ud83d\\ude00":2}'.encode(), id="escaped-surrogate-pair"),
        pytest.param(b'{"__proto__":1,"__proto__":2}', id="proto"),
    ],
)
def test_refuses_duplicate_keys(data: bytes) -> None:
    assert_invalid(data)


@pytest.mark.parametrize(
    "number",
    [
        pytest.param("NaN", id="nan"),
        pytest.param("Infinity", id="infinity"),
        pytest.param("-Infinity", id="minus-infinity"),
        pytest.param("1e999", id="becomes-infinity"),
        pytest.param("-1e999", id="becomes-minus-infinity"),
        pytest.param(str(MAX_SAFE_INTEGER + 1), id="unsafe-integer"),
        pytest.param(str(-MAX_SAFE_INTEGER - 1), id="unsafe-negative-integer"),
        pytest.param("9" * 5_000, id="5000-digits"),
        pytest.param("-" + "9" * 5_000, id="minus-5000-digits"),
        pytest.param("01", id="leading-zero"),
        pytest.param("-01", id="negative-leading-zero"),
        pytest.param("+1", id="plus-sign"),
        pytest.param(".5", id="no-whole-part"),
        pytest.param("1.", id="no-fraction"),
        pytest.param("0x10", id="hexadecimal"),
        pytest.param("1_000", id="underscore"),
        pytest.param("\u0661", id="arabic-indic-digit"),
        pytest.param("1\uff11", id="full-width-digit"),
    ],
)
def test_refuses_numbers_that_are_not_exact_json(number: str) -> None:
    assert_invalid(f'{{"a":{number}}}'.encode())
    assert_invalid(f'{{"a":[[{number}]]}}'.encode())


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(b'{"a":"\\ud800"}', id="high-in-a-string"),
        pytest.param(b'{"a":"\\udc00"}', id="low-in-a-string"),
        pytest.param(b'{"a":"x\\udbffy"}', id="between-characters"),
        pytest.param(b'{"a":"\\udc00\\ud800"}', id="reversed-pair"),
        pytest.param(b'{"\\ud800":1}', id="in-a-key"),
        pytest.param(b'{"o":{"\\udc00":1}}', id="in-a-nested-key"),
        pytest.param(b'{"a":[0,[{"b":["ok","\\ud800"]}]]}', id="deep-in-an-array"),
    ],
)
def test_refuses_lone_surrogates(data: bytes) -> None:
    assert_invalid(data)


@pytest.mark.parametrize(
    "text",
    [
        pytest.param(b"a\nb", id="raw-newline"),
        pytest.param(b"a\tb", id="raw-tab"),
        pytest.param(b"a\x00b", id="raw-nul"),
        pytest.param(b"a\x1fb", id="raw-unit-separator"),
        pytest.param(b"\\u1_23", id="underscore-in-escape"),
        pytest.param(b"\\u12", id="short-escape"),
        pytest.param(b"\\u 123", id="space-in-escape"),
        pytest.param(b"\\q", id="unknown-escape"),
    ],
)
def test_refuses_bad_characters_and_escapes_in_strings(text: bytes) -> None:
    assert_invalid(b'{"a":"' + text + b'"}')
    assert_invalid(b'{"' + text + b'":1}')


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(b'{"k":"PLANTED-4111", }', id="syntax"),
        pytest.param(b'{"PLANTED-4111":1,"PLANTED-4111":2}', id="duplicate-key"),
        pytest.param(b'{"k":"PLANTED-4111\\ud800"}', id="surrogate"),
        pytest.param(b'{"k":"PLANTED-4111","n":NaN}', id="nan"),
        pytest.param(b'{"k":"PLANTED-4111\xff"}', id="utf-8"),
        pytest.param(b'{"k":"PLANTED-4111","n":' + b"9" * 5_000 + b"}", id="huge-integer"),
    ],
)
def test_the_error_never_holds_the_input(data: bytes) -> None:
    error = refusal(data)

    assert "PLANTED-4111" not in f"{error} {error!r} {error.args} {vars(error)}"


def test_repr_and_str_of_a_document_never_show_its_content() -> None:
    document = parse(b'{"PLANTED-name":"PLANTED-value","n":41112222}')

    shown = f"{document!r} {document}"

    assert "PLANTED" not in shown
    assert "41112222" not in shown


def test_a_document_cannot_be_given_another_root() -> None:
    document = parse(b"{}")
    field = dataclasses.fields(document)[0].name

    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(document, field, {})


@pytest.mark.parametrize(
    ("data", "root"),
    [
        pytest.param(b"{}", {}, id="empty-object"),
        pytest.param(b' \t\r\n{"a":1} \t\r\n', {"a": 1}, id="surrounding-space"),
        pytest.param(b'{"a":"\\ud83d\\ude00"}', {"a": "😀"}, id="surrogate-pair"),
        pytest.param(b'{"__proto__":{"a":1}}', {"__proto__": {"a": 1}}, id="proto-is-a-key"),
        pytest.param(
            b'{"a":{"k":1},"b":{"k":2},"c":"a"}',
            {"a": {"k": 1}, "b": {"k": 2}, "c": "a"},
            id="same-name-in-two-objects",
        ),
        pytest.param(
            b'{"a":[9007199254740991,-9007199254740991]}',
            {"a": [MAX_SAFE_INTEGER, -MAX_SAFE_INTEGER]},
            id="largest-safe-integers",
        ),
    ],
)
def test_accepts(data: bytes, root: dict[str, object]) -> None:
    assert parse(data).root == root


def test_keeps_whole_numbers_decimals_and_booleans_apart() -> None:
    root = parse(b'{"i":1000,"f":1000.0,"e":1e3,"t":true,"z":false,"n":null}').root

    assert {name: type(value) for name, value in root.items()} == {
        "i": int,
        "f": float,
        "e": float,
        "t": bool,
        "z": bool,
        "n": type(None),
    }


@pytest.mark.parametrize("vector", VECTORS["numbers"], ids=lambda vector: str(vector["json"]))
def test_reads_a_number_written_by_javascript_as_the_same_double(vector: dict[str, str]) -> None:
    value = parse(f'{{"value": {vector["json"]}}}'.encode()).root["value"]

    assert isinstance(value, int | float)
    assert struct.pack(">d", float(value)).hex() == vector["float64"]


def test_reads_every_text_written_by_javascript_as_the_same_code_points() -> None:
    assert VECTORS["texts"]
    for vector in VECTORS["texts"]:
        value = parse(f'{{"value": {vector["json"]}}}'.encode()).root["value"]

        assert isinstance(value, str)
        assert [ord(character) for character in value] == vector["codePoints"], vector["json"]


texts = st.text(st.characters(codec="utf-8"), max_size=20)
scalars = (
    st.none()
    | st.booleans()
    | st.integers(-MAX_SAFE_INTEGER, MAX_SAFE_INTEGER)
    | st.floats(allow_nan=False, allow_infinity=False)
    | texts
)
values = st.recursive(
    scalars,
    lambda children: st.lists(children, max_size=5) | st.dictionaries(texts, children, max_size=5),
    max_leaves=30,
)


@given(st.dictionaries(texts, values, max_size=5), st.booleans())
def test_any_json_object_python_can_write_is_read_back_as_the_same_value(
    written: dict[str, object], ensure_ascii: bool
) -> None:
    data = json.dumps(written, ensure_ascii=ensure_ascii).encode()

    root = parse(data).root

    # Compared as text, because 1 == 1.0 == True in Python.
    assert json.dumps(root, sort_keys=True) == json.dumps(written, sort_keys=True)


FRAGMENTS = [*'{}[]",:\\ \n0123456789.eE+-é', "true", "null", "NaN", "Infinity", "\\u", "\\ud800"]
json_like = st.lists(st.sampled_from(FRAGMENTS), max_size=60).map("".join)


@given(
    st.binary(max_size=300)
    | json_like.map(str.encode)
    | json_like.map(lambda text: ('{"a":' + text + "}").encode())
)
def test_any_bytes_either_parse_or_raise_a_domain_error_and_nothing_else(data: bytes) -> None:
    try:
        document = parse(data)
    except DomainError as error:
        assert error.code in (ErrorCode.VALIDATION_FAILED, ErrorCode.PAYLOAD_TOO_LARGE)
    else:
        assert isinstance(document.root, dict)


@pytest.mark.parametrize(
    ("data", "code"),
    [
        pytest.param(
            b'"' + b'\\"' * (MAX_BYTES // 2 - 1),
            ErrorCode.VALIDATION_FAILED,
            id="unclosed-string-of-escaped-quotes",
        ),
        pytest.param(b'"' * MAX_BYTES, ErrorCode.VALIDATION_FAILED, id="quotes"),
        pytest.param(b"]" * MAX_BYTES, ErrorCode.VALIDATION_FAILED, id="closing-brackets"),
        pytest.param(b"[" * MAX_BYTES, ErrorCode.PAYLOAD_TOO_LARGE, id="opening-brackets"),
        pytest.param(b"," * MAX_BYTES, ErrorCode.PAYLOAD_TOO_LARGE, id="commas"),
        pytest.param(b'{"a": 0.' + b"1" * (MAX_BYTES - 9) + b"}", None, id="one-long-number"),
    ],
)
def test_handles_hostile_text_in_linear_time(data: bytes, code: ErrorCode | None) -> None:
    assert len(data) <= MAX_BYTES
    refused: ErrorCode | None = None
    started = time.perf_counter()

    try:
        parse(data)
    except DomainError as error:
        refused = error.code

    assert time.perf_counter() - started < 0.5
    assert refused is code
