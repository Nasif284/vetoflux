import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { FakeMcpServer, type FakeMcpTransport } from "../../../src/mcp/fake-mcp-server.ts";
import { createTestCertificate, type ITestCertificate } from "../../../src/mcp/test-certificate.ts";

const PAGES = [[{ name: "one", inputSchema: {} }], [{ name: "two", inputSchema: {} }]];

let certificate: ITestCertificate;
let server: FakeMcpServer;

beforeAll(() => {
  certificate = createTestCertificate(["mcp.test"]);
});

afterEach(async () => {
  await server.close();
});

async function start(transport: FakeMcpTransport): Promise<void> {
  server = await FakeMcpServer.start({ ...certificate, transport, pages: PAGES });
}

function send(
  method: string,
  path: string,
  message?: unknown,
  headers: Record<string, string> = {},
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const options = {
      host: "127.0.0.1",
      servername: "mcp.test",
      port: server.port,
      ca: certificate.cert,
      method,
      path,
      headers,
    };
    request(options, resolve)
      .on("error", reject)
      .end(message === undefined ? undefined : JSON.stringify(message));
  });
}

async function textOf(response: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of response) text += String(chunk);
  return text;
}

/** Returns a function that waits until the stream has held the wanted text. */
function follow(stream: IncomingMessage): (wanted: string) => Promise<void> {
  let text = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    text += chunk;
  });
  return async (wanted) => {
    while (!text.includes(wanted)) {
      await new Promise((resolve) => stream.once("data", resolve));
    }
  };
}

const rpc = (id: number, method: string, params: Record<string, unknown> = {}) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
});

const INITIALIZE = rpc(1, "initialize", { protocolVersion: "2025-06-18" });

describe("FakeMcpServer", () => {
  it("speaks Streamable HTTP with a session and pages", async () => {
    await start("streamable_http");

    const initialized = await send("POST", "/mcp", INITIALIZE);
    const session = { "mcp-session-id": String(initialized.headers["mcp-session-id"]) };
    expect(await textOf(initialized)).toContain('"protocolVersion":"2025-06-18"');

    const notification = { jsonrpc: "2.0", method: "notifications/initialized" };
    expect((await send("POST", "/mcp", notification, session)).statusCode).toBe(202);
    expect((await send("POST", "/mcp", rpc(2, "tools/list"))).statusCode).toBe(400);

    const first = await textOf(await send("POST", "/mcp", rpc(2, "tools/list"), session));
    expect(JSON.parse(first)).toMatchObject({ result: { tools: PAGES[0], nextCursor: "page-2" } });
    const next = rpc(3, "tools/list", { cursor: "page-2" });
    const second = await textOf(await send("POST", "/mcp", next, session));
    expect(JSON.parse(second)).toEqual({ jsonrpc: "2.0", id: 3, result: { tools: PAGES[1] } });

    expect((await send("DELETE", "/mcp", undefined, session)).statusCode).toBe(200);
    expect(server.requests.at(-1)).toMatchObject({ method: "DELETE", url: "/mcp", body: null });
  });

  it("speaks SSE with an endpoint event and answers on the stream", async () => {
    await start("sse");

    const stream = await send("GET", "/mcp");
    const seen = follow(stream);
    expect(stream.headers["content-type"]).toBe("text/event-stream");
    await seen("event: endpoint\ndata: /messages?session=1\n\n");

    const accepted = await send("POST", "/messages?session=1", INITIALIZE);
    expect(accepted.statusCode).toBe(202);
    await seen('"protocolVersion":"2025-06-18"');
    await send("POST", "/messages?session=1", rpc(2, "tools/list"));
    await seen('"nextCursor":"page-2"');
  });
});
