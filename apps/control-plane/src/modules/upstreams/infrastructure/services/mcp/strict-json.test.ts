import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamRequestError } from "../http/upstream-request-error.ts";
import { parseStrictJson } from "./strict-json.ts";

const MARKER = "made-up-marker-7731";
const DEPTH = 100_000;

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

    expect(error.failure).toBe(UpstreamSyncFailures.INVALID_RESPONSE);
    expect(error.cause).toBeUndefined();
    expect(inspect(error, { depth: null, showHidden: true })).not.toContain(MARKER);
  });

  it("refuses a duplicate key below 100000 levels of nesting", () => {
    const text = `${"[".repeat(DEPTH)}{"a":1,"a":2}${"]".repeat(DEPTH)}`;

    expect(refusalOf(text).failure).toBe(UpstreamSyncFailures.INVALID_RESPONSE);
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

  it("reads a 100000-level nested array without overflowing the stack", () => {
    let value = parseStrictJson(`${"[".repeat(DEPTH)}${"]".repeat(DEPTH)}`);

    let levels = 0;
    while (Array.isArray(value)) {
      levels += 1;
      value = value[0];
    }
    expect(levels).toBe(DEPTH);
  });
});
