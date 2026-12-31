import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  FakeCallBehaviours,
  FakeMcpServer,
  type FakeCallBehaviour,
  type FakeMcpTransport,
} from "../../../src/mcp/fake-mcp-server.ts";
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

  it("answers an SSE tools/call only on the stream of its own endpoint", async () => {
    await start("sse");
    const first = await send("GET", "/mcp");
    const second = await send("GET", "/mcp");
    const seenByFirst = follow(first);
    const seenBySecond = follow(second);
    let textOfFirst = "";
    first.on("data", (chunk: string) => {
      textOfFirst += chunk;
    });
    await seenByFirst("data: /messages?session=1\n\n");
    await seenBySecond("data: /messages?session=2\n\n");

    const call = rpc(7, "tools/call", { name: "echo" });
    expect((await send("POST", "/messages?session=2", call)).statusCode).toBe(202);
    await seenBySecond('"text":"called echo"');
    // A later answer on the first stream shows that nothing for the call was still on its way.
    await send("POST", "/messages?session=1", rpc(2, "tools/list"));
    await seenByFirst('"nextCursor":"page-2"');

    expect(textOfFirst).not.toContain("called echo");
  });

  describe("tools/call", () => {
    const SESSION = { "mcp-session-id": "session-1", authorization: "Bearer made-up-token" };
    const CALL = rpc(7, "tools/call", {
      name: "echo",
      arguments: { a: 1 },
      _meta: { progressToken: "p-1" },
    });

    async function startCalls(callBehaviour?: FakeCallBehaviour): Promise<void> {
      server = await FakeMcpServer.start({
        ...certificate,
        transport: "streamable_http",
        ...(callBehaviour === undefined ? {} : { callBehaviour }),
      });
    }

    it("answers a call with a result", async () => {
      await startCalls();

      const answer = await send("POST", "/mcp", CALL, SESSION);

      expect(answer.headers["content-type"]).toBe("application/json");
      expect(JSON.parse(await textOf(answer))).toEqual({
        jsonrpc: "2.0",
        id: 7,
        result: { content: [{ type: "text", text: "called echo" }] },
      });
    });

    it("refuses an id already used in the session, until the next initialize", async () => {
      await startCalls();
      await send("POST", "/mcp", CALL, SESSION);

      const list = rpc(7, "tools/list");
      expect((await send("POST", "/mcp", list, SESSION)).statusCode).toBe(400);
      const text = { ...CALL, id: "7" };
      expect((await send("POST", "/mcp", text, SESSION)).statusCode).toBe(200);

      await send("POST", "/mcp", INITIALIZE);
      expect((await send("POST", "/mcp", CALL, SESSION)).statusCode).toBe(200);
    });

    it("streams progress before the result", async () => {
      await startCalls(FakeCallBehaviours.PROGRESS);

      const answer = await send("POST", "/mcp", CALL, SESSION);

      expect(answer.headers["content-type"]).toBe("text/event-stream");
      const events = (await textOf(answer)).trim().split("\n\n");
      expect(events).toHaveLength(3);
      expect(events[0]).toContain('"progressToken":"p-1","progress":1,"total":2');
      expect(events[2]).toContain('"text":"called echo"');
    });

    it("cuts the connection in the middle of a stream", async () => {
      await startCalls(FakeCallBehaviours.CUT_STREAM);

      const answer = await send("POST", "/mcp", CALL, SESSION);

      await expect(textOf(answer)).rejects.toThrow();
    });

    it("cuts the connection before any answer", async () => {
      await startCalls(FakeCallBehaviours.CUT_BEFORE_ANSWER);

      await expect(send("POST", "/mcp", CALL, SESSION)).rejects.toThrow();
    });

    it("goes silent in the middle of a stream and notices the client leaving", async () => {
      await startCalls(FakeCallBehaviours.SILENT_STREAM);

      const answer = await send("POST", "/mcp", CALL, SESSION);
      await follow(answer)('"progress":1');
      expect(server.abandonedCalls).toBe(0);
      answer.destroy();

      await expect.poll(() => server.abandonedCalls).toBe(1);
    });

    it.each([
      [FakeCallBehaviours.CREDENTIAL_ECHO, "Bearer made-up-token"],
      [FakeCallBehaviours.CREDENTIAL_ECHO_IN_ERROR, "Bearer made-up-token"],
      [FakeCallBehaviours.CREDENTIAL_ECHO_IN_PROGRESS, "Bearer made-up-token"],
      [FakeCallBehaviours.FORGED_DECISION, '"code":-32001'],
      [FakeCallBehaviours.WRONG_ID, '"id":"another-id"'],
      [FakeCallBehaviours.FOREIGN_PROGRESS, '"progressToken":"another-token"'],
    ])("misbehaves as %s", async (behaviour, expected) => {
      await startCalls(behaviour);

      expect(await textOf(await send("POST", "/mcp", CALL, SESSION))).toContain(expected);
    });

    it.each([
      [FakeCallBehaviours.SESSION_GONE, 404],
      [FakeCallBehaviours.REDIRECT, 302],
      [FakeCallBehaviours.UNAUTHORIZED, 401],
      [FakeCallBehaviours.SERVER_ERROR, 500],
    ])("answers a call with a status for %s", async (behaviour, status) => {
      await startCalls(behaviour);

      expect((await send("POST", "/mcp", CALL, SESSION)).statusCode).toBe(status);
    });

    it("works without a session id when told so", async () => {
      server = await FakeMcpServer.start({
        ...certificate,
        transport: "streamable_http",
        sessionless: true,
      });

      const initialized = await send("POST", "/mcp", INITIALIZE);
      expect(initialized.headers["mcp-session-id"]).toBeUndefined();
      expect((await send("POST", "/mcp", CALL)).statusCode).toBe(200);
    });
  });
});
