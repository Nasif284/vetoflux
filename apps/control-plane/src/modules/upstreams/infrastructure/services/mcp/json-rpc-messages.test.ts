import { describe, expect, it } from "vitest";
import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamRequestError } from "../http/upstream-request-error.ts";
import { parseMessages } from "./json-rpc-messages.ts";

const RESULT = { jsonrpc: "2.0", id: 1, result: { tools: [] } };

describe("parseMessages", () => {
  it.each([
    { name: "a scalar", value: 1 },
    { name: "null", value: null },
    { name: "no jsonrpc version", value: { id: 1, result: {} } },
    { name: "another jsonrpc version", value: { ...RESULT, jsonrpc: "1.0" } },
    { name: "an answer without an id", value: { jsonrpc: "2.0", result: {} } },
    { name: "an answer with a null id", value: { ...RESULT, id: null } },
    { name: "a request with a null id", value: { jsonrpc: "2.0", id: null, method: "x" } },
    { name: "a result that is not an object", value: { ...RESULT, result: [] } },
    { name: "neither a result nor an error", value: { jsonrpc: "2.0", id: 1 } },
    { name: "both a result and an error", value: { ...RESULT, error: { code: 1 } } },
    { name: "one bad message in a batch", value: [RESULT, 1] },
    { name: "a batch inside a batch", value: [[RESULT]] },
  ])("refuses $name", ({ value }) => {
    const parse = () => parseMessages(JSON.stringify(value));

    expect(parse).toThrow(UpstreamRequestError);
    expect(parse).toThrow(
      expect.objectContaining({ failure: UpstreamSyncFailures.INVALID_RESPONSE }),
    );
  });

  it("does not keep the text of an error answer", () => {
    const error = { code: -32603, message: "made-up upstream text" };

    expect(() => parseMessages(JSON.stringify({ jsonrpc: "2.0", id: 1, error }))).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("made-up") as string }),
    );
  });

  it("tells results, server requests and notifications apart, also in a batch", () => {
    const batch = [
      { jsonrpc: "2.0", method: "notifications/message", params: {} },
      { jsonrpc: "2.0", id: "srv-1", method: "sampling/createMessage" },
      RESULT,
    ];

    expect(parseMessages(JSON.stringify(batch))).toEqual([
      { kind: "notification" },
      { kind: "request", id: "srv-1" },
      { kind: "result", id: 1, result: { tools: [] } },
    ]);
  });
});
