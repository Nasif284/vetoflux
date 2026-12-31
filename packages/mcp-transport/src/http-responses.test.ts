import { describe, expect, it } from "vitest";
import type { IGuardedResponse } from "./guarded-https-transport.ts";
import { checkStatus, contentTypeOf, readText } from "./http-responses.ts";
import { TransportFailures } from "./transport-failure.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";

function response(
  overrides: { status?: number; contentType?: string; chunks?: number[][] } = {},
): IGuardedResponse {
  const { status = 200, contentType, chunks = [] } = overrides;
  async function* body() {
    for (const chunk of chunks) yield await Promise.resolve(Uint8Array.from(chunk));
  }
  return {
    status,
    headers: contentType === undefined ? {} : { "content-type": contentType },
    body: body(),
  };
}

const bytesOf = (text: string): number[] => [...Buffer.from(text, "utf8")];

describe("checkStatus", () => {
  it.each([200, 202, 299])("accepts %i", (status) => {
    expect(() => {
      checkStatus(response({ status }));
    }).not.toThrow();
  });

  it.each([
    { status: 401, failure: TransportFailures.CREDENTIAL_REJECTED },
    { status: 403, failure: TransportFailures.CREDENTIAL_REJECTED },
    { status: 0, failure: TransportFailures.HTTP_STATUS },
    { status: 199, failure: TransportFailures.HTTP_STATUS },
    { status: 300, failure: TransportFailures.HTTP_STATUS },
    { status: 404, failure: TransportFailures.HTTP_STATUS },
    { status: 500, failure: TransportFailures.HTTP_STATUS },
  ])("refuses $status as $failure", ({ status, failure }) => {
    expect(() => {
      checkStatus(response({ status }));
    }).toThrow(new UpstreamRequestError(failure));
  });
});

describe("contentTypeOf", () => {
  it.each([
    { header: "application/json", type: "application/json" },
    { header: " Text/Event-Stream ; charset=utf-8", type: "text/event-stream" },
    { header: undefined, type: "" },
  ])("reads $header as '$type'", ({ header, type }) => {
    const options = header === undefined ? {} : { contentType: header };

    expect(contentTypeOf(response(options))).toBe(type);
  });
});

describe("readText", () => {
  it("joins a character split across chunks", async () => {
    const [first = 0, second = 0] = bytesOf("\u00e9");

    await expect(readText(response({ chunks: [[first], [second]] }))).resolves.toBe("\u00e9");
  });

  it("keeps a byte order mark, so the JSON parser refuses it", async () => {
    await expect(readText(response({ chunks: [bytesOf("\ufeff{}")] }))).resolves.toBe("\ufeff{}");
  });

  it("refuses bytes that are not UTF-8", async () => {
    await expect(readText(response({ chunks: [[0xff, 0xfe]] }))).rejects.toMatchObject({
      failure: TransportFailures.INVALID_RESPONSE,
    });
  });
});
