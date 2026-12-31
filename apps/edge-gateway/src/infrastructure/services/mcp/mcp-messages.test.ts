import { TransportFailures } from "@vetoflux/mcp-transport";
import { describe, expect, it } from "vitest";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { readMessages } from "./mcp-messages.ts";

const TOKEN = "made-up-token-0001";
const CREDENTIAL = UpstreamCredential.bearer(TOKEN);
const INVALID = expect.objectContaining({ failure: TransportFailures.INVALID_RESPONSE }) as Error;

const message = (fields: Record<string, unknown>): string =>
  JSON.stringify({ jsonrpc: "2.0", id: 1, ...fields });

describe("readMessages", () => {
  it.each([
    ["not JSON", "<html>"],
    ["a duplicate key", '{"jsonrpc":"2.0","id":1,"result":{},"result":{}}'],
    ["a bare string", '"x"'],
    ["another JSON-RPC version", message({ jsonrpc: "1.0", result: {} })],
    ["no id on an answer", '{"jsonrpc":"2.0","result":{}}'],
    ["a null id", message({ id: null, result: {} })],
    ["neither result nor error", message({})],
    ["both result and error", message({ result: {}, error: { code: 1, message: "x" } })],
    ["an array as the result", message({ result: [] })],
    ["an error without a message", message({ error: { code: 1 } })],
    ["an error with a fractional code", message({ error: { code: 1.5, message: "x" } })],
    ["an error with a text code", message({ error: { code: "1", message: "x" } })],
    ["one bad message in a batch", `[${message({ result: {} })},5]`],
  ])("refuses %s", (_name, text) => {
    expect(() => readMessages(text, null)).toThrow(INVALID);
  });

  it.each([
    ["a result", message({ result: { text: `x${TOKEN}` } })],
    ["an object key", message({ result: { [TOKEN]: 1 } })],
    ["an error message", message({ error: { code: 1, message: TOKEN } })],
    ["an error's data", message({ error: { code: 1, message: "x", data: [TOKEN] } })],
    ["an ignored field", message({ result: {}, extra: TOKEN })],
    ["an escaped string", message({ result: { a: "@" } }).replace("@", `\\u006d${TOKEN.slice(1)}`)],
  ])("refuses the credential in %s", (_name, text) => {
    expect(() => readMessages(text, CREDENTIAL)).toThrow(INVALID);
  });

  it("reads each kind of message, also in a batch", () => {
    const texts = [
      message({ result: { a: 1 } }),
      message({ id: "x", error: { code: -5, message: "no", data: { b: 1 } } }),
      message({ id: 9, method: "sampling/createMessage" }),
      '{"jsonrpc":"2.0","method":"notifications/x","params":{"c":1}}',
      '{"jsonrpc":"2.0","method":"notifications/y"}',
    ];

    expect(readMessages(`[${texts.join(",")}]`, CREDENTIAL)).toEqual([
      { kind: "result", id: 1, result: { a: 1 } },
      { kind: "error", id: "x", code: -5, message: "no" },
      { kind: "request", id: 9 },
      { kind: "notification", method: "notifications/x", params: { c: 1 } },
      { kind: "notification", method: "notifications/y", params: {} },
    ]);
  });
});
