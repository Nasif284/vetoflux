import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { TransportFailures } from "./transport-failure.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";
import { parseStrictJson } from "./strict-json.ts";

const MARKER = "made-up-marker-7731";
const MAX_DEPTH = 100;
const MAX_VALUES = 100_000;

function nestedArrays(depth: number, inner = ""): string {
  return `${"[".repeat(depth)}${inner}${"]".repeat(depth)}`;
}

function refusalOf(text: string): UpstreamRequestError {
  let reason: unknown;
  try {
    parseStrictJson(text);
  } catch (error) {
    reason = error;
  }
  expect(reason).toBeInstanceOf(UpstreamRequestError);
  return reason as UpstreamRequestError;
}

describe("parseStrictJson refusals", () => {
  it.each([
    { name: "a duplicate key at the top level", text: `{"a":"${MARKER}","a":2}` },
    { name: "a duplicate key in a nested object", text: `{"x":{"a":"${MARKER}","a":2}}` },
    {
      name: "a duplicate key in an object in an array",
      text: `{"x":[{"${MARKER}":1,"a":1,"a":2}]}`,
    },
    { name: "keys equal only after unescaping", text: `{"a":"${MARKER}","\\u0061":2}` },
    { name: "a duplicate __proto__ key", text: `{"__proto__":"${MARKER}","__proto__":2}` },
    { name: "broken JSON", text: `{"a":"${MARKER}",}` },
    { name: "text that is not JSON", text: `<html>${MARKER}</html>` },
    { name: "a second value", text: `{} "${MARKER}"` },
    { name: "empty text", text: "" },
    { name: "a leading byte order mark", text: `\ufeff{"a":"${MARKER}"}` },
  ])("refuses $name without quoting the input", ({ text }) => {
    const error = refusalOf(text);

    expect(error.failure).toBe(TransportFailures.INVALID_RESPONSE);
    expect(error.cause).toBeUndefined();
    expect(inspect(error, { depth: null, showHidden: true })).not.toContain(MARKER);
  });

  it("refuses a duplicate key at the deepest level allowed", () => {
    const text = nestedArrays(MAX_DEPTH - 1, '{"a":1,"a":2}');

    expect(refusalOf(text).failure).toBe(TransportFailures.INVALID_RESPONSE);
  });

  it.each([
    { name: "101 levels of arrays", text: nestedArrays(MAX_DEPTH + 1) },
    { name: "101 levels of objects", text: `${'{"a":'.repeat(MAX_DEPTH + 1)}1` },
    { name: "100000 levels that never close", text: "[".repeat(100_000) },
    { name: "more than 100000 values", text: `[${"1,".repeat(MAX_VALUES)}1]` },
    { name: "more than 100000 empty objects", text: `[${"{},".repeat(MAX_VALUES)}{}]` },
  ])("refuses $name before parsing it", ({ text }) => {
    const parse = vi.spyOn(JSON, "parse");
    try {
      expect(refusalOf(text).failure).toBe(TransportFailures.TOO_LARGE);
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });

  it.each(['{"a', '"\\', '{"a":"\\"', '["'])("refuses the unfinished string in %s", (text) => {
    expect(refusalOf(text).failure).toBe(TransportFailures.INVALID_RESPONSE);
  });
});

describe("parseStrictJson accepted text", () => {
  it.each([
    { name: "the same key in sibling objects", text: '[{"a":1},{"a":2}]' },
    { name: "the same key in a parent and its child", text: '{"a":{"a":{"a":1}}}' },
    { name: "a key again after a nested object", text: '{"x":{"a":1},"a":2}' },
    { name: "key-like text inside a string", text: JSON.stringify({ a: '{"a":1,"a":2}' }) },
    { name: "an escaped quote at the end of a string", text: '{"a":"q\\"","b":"a"}' },
    { name: "a backslash before the closing quote", text: '{"a":"q\\\\","b":{"a":1}}' },
    { name: "a backslash and a quote at the end", text: '{"a\\\\\\"":1,"a\\\\":2}' },
    { name: "braces and commas inside strings", text: '{"a":"},{\\"b\\":","b":"[,]"}' },
    { name: "an array of equal strings", text: '{"a":["a","a","a"]}' },
    { name: "one __proto__ key", text: '{"__proto__":{"a":1}}' },
    { name: "whitespace everywhere", text: ' { "a" :\n[ 1 , -2.5e3 ] ,\t"b" : null }\r\n' },
    { name: "a string", text: '"text"' },
    { name: "a number", text: "12.5" },
    { name: "a boolean", text: "false" },
    { name: "null", text: "null" },
  ])("reads $name as JSON.parse does", ({ text }) => {
    expect(parseStrictJson(text)).toStrictEqual(JSON.parse(text));
  });

  it.each([
    { name: "100 levels of nesting", text: nestedArrays(MAX_DEPTH) },
    { name: "many values below the limit", text: `[${"1,".repeat(MAX_VALUES - 10)}1]` },
    {
      name: "brackets and commas inside a long string",
      text: JSON.stringify({ a: "[{,".repeat(MAX_VALUES) }),
    },
  ])("reads $name", ({ text }) => {
    expect(parseStrictJson(text)).toStrictEqual(JSON.parse(text));
  });
});

describe("parseStrictJson with a lower limit", () => {
  const zeros = (count: number) => `[${Array<number>(count).fill(0).join(",")}]`;

  it("refuses more values than the caller allows, but not fewer", () => {
    expect(() => parseStrictJson(zeros(20), { maxValues: 10 })).toThrow(UpstreamRequestError);
    expect(parseStrictJson(zeros(5), { maxValues: 10 })).toEqual([0, 0, 0, 0, 0]);
  });
});
