import { describe, expect, it } from "vitest";
import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import type { IGuardedOperation, IGuardedRequest } from "../http/guarded-https-transport.ts";
import { SseSession } from "./sse-session.ts";

const BASE = new URL("https://mcp.example.com/mcp");
const LIMITS = { maxEventBytes: 1024, maxServerRequests: 5 };

async function* streamOf(text: string): AsyncGenerator<Uint8Array, void, undefined> {
  yield await Promise.resolve(new TextEncoder().encode(text));
}

function operationNaming(endpoint: string) {
  const requests: IGuardedRequest[] = [];
  const operation: IGuardedOperation = {
    request: (request) => {
      requests.push(request);
      return Promise.resolve({
        status: request.method === "GET" ? 200 : 202,
        headers: { "content-type": "text/event-stream" },
        body: streamOf(`event: endpoint\ndata: ${endpoint}\n\n`),
      });
    },
    close: () => undefined,
  };
  return { operation, requests };
}

describe("SseSession endpoint", () => {
  it.each([
    ["on another origin", "https://evil.example.com/messages"],
    ["over plain http", "http://mcp.example.com/messages"],
    ["as a blob URL of the same origin", "blob:https://mcp.example.com/messages"],
  ])("refuses an endpoint %s", async (_label, endpoint) => {
    const { operation, requests } = operationNaming(endpoint);

    await expect(SseSession.open(operation, BASE, LIMITS)).rejects.toMatchObject({
      failure: UpstreamSyncFailures.INVALID_RESPONSE,
    });
    expect(requests).toHaveLength(1);
  });

  it("posts to a relative endpoint on the saved origin", async () => {
    const { operation, requests } = operationNaming("/messages?session=1");

    const session = await SseSession.open(operation, BASE, LIMITS);
    await session.notify("notifications/initialized");

    expect(requests[1]?.url.href).toBe("https://mcp.example.com/messages?session=1");
  });
});
