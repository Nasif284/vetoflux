import { ErrorCodes } from "@vetoflux/errors";
import type { IGuardedOperation, IGuardedRequest, IGuardedTarget } from "@vetoflux/mcp-transport";
import { beforeEach, describe, expect, it } from "vitest";
import type { IMcpSession } from "../../../application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  ICallProgress,
  IUpstreamCall,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { ProtocolVersions } from "../../../domain/enums/protocol-version.enum.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { StreamableHttpConnection } from "./streamable-http-connection.ts";

const SESSION: IMcpSession = {
  upstreamSessionId: "session-1",
  protocolVersion: ProtocolVersions.V2025_06_18,
};
const CALL: IUpstreamCall = {
  requestId: "agent-1",
  name: "echo",
  arguments: null,
  progressToken: "p-1",
};

interface IScriptedAnswer {
  readonly status?: number;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}

/** Answers each request with the next scripted answer, in order. */
class ScriptedTransport {
  readonly targets: IGuardedTarget[] = [];
  readonly requests: IGuardedRequest[] = [];
  closed = 0;
  answers: IScriptedAnswer[] = [];

  open(target: IGuardedTarget): IGuardedOperation {
    this.targets.push(target);
    return {
      request: (request) => {
        this.requests.push(request);
        const { status = 200, headers = {}, body = "" } = this.answers.shift() ?? {};
        return Promise.resolve({
          status,
          headers: { "content-type": "application/json", ...headers },
          // eslint-disable-next-line @typescript-eslint/require-await -- a body is always async
          body: (async function* () {
            yield Buffer.from(body);
          })(),
        });
      },
      close: () => {
        this.closed += 1;
      },
    };
  }
}

let shortRequests: ScriptedTransport;
let calls: ScriptedTransport;
let connection: StreamableHttpConnection;
let started: number;
let progress: ICallProgress[];
const listener: ICallListener = {
  streamStarted: () => {
    started += 1;
  },
  progressed: (step) => {
    progress.push(step);
  },
};

beforeEach(() => {
  shortRequests = new ScriptedTransport();
  calls = new ScriptedTransport();
  started = 0;
  progress = [];
  connection = new StreamableHttpConnection({
    shortRequests,
    calls,
    url: new URL("https://mcp.example.test/mcp?team=1"),
    credential: UpstreamCredential.bearer("made-up-token-0001"),
    signal: new AbortController().signal,
    maxMessageBytes: 5_000,
    maxServerRequests: 2,
  });
});

const json = (id: unknown, fields: Record<string, unknown>): IScriptedAnswer => ({
  body: JSON.stringify({ jsonrpc: "2.0", id, ...fields }),
});
const events = (...messages: unknown[]): IScriptedAnswer => ({
  headers: { "content-type": "text/event-stream; charset=utf-8" },
  body: messages
    .map((data) => `data: ${JSON.stringify({ jsonrpc: "2.0", ...(data as object) })}\n\n`)
    .join(""),
});
const progressed = (params: Record<string, unknown>) => ({
  method: "notifications/progress",
  params,
});
const RESULT = { id: "agent-1", result: { ok: true } };

function call(...answers: IScriptedAnswer[]) {
  calls.answers = answers;
  return connection.callTool(SESSION, CALL, listener);
}

describe("StreamableHttpConnection", () => {
  it("keeps the credential on the upstream's own origin", async () => {
    await call(json("agent-1", { result: {} }));

    expect(calls.targets).toHaveLength(1);
    expect(calls.targets[0]).toMatchObject({
      origin: "https://mcp.example.test",
      credentialHeaders: { authorization: "Bearer made-up-token-0001" },
    });
    expect(calls.requests[0]?.url.href).toBe("https://mcp.example.test/mcp?team=1");
    expect(shortRequests.targets).toEqual([]);
  });

  it("shares one operation, and so one time limit, between the pages of a list", async () => {
    shortRequests.answers = [
      json(1, { result: { tools: [], nextCursor: "two" } }),
      json(2, { result: { tools: [], nextCursor: null } }),
    ];

    await expect(connection.listTools(SESSION, null)).resolves.toEqual({
      tools: [],
      nextCursor: "two",
    });
    await expect(connection.listTools(SESSION, "two")).resolves.toEqual({
      tools: [],
      nextCursor: null,
    });

    expect(shortRequests.targets).toHaveLength(1);
  });

  it.each([
    ["no tools", {}],
    ["an object as the tools", { tools: {} }],
    ["an empty cursor", { tools: [], nextCursor: "" }],
    ["a number as the cursor", { tools: [], nextCursor: 2 }],
  ])("refuses a list with %s", async (_name, result) => {
    shortRequests.answers = [json(1, { result })];

    await expect(connection.listTools(SESSION, null)).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
    });
  });

  it.each(["", "two words", "caf\u00e9", "s".repeat(1025)])(
    "refuses the session id %j",
    async (sessionId) => {
      shortRequests.answers = [
        {
          ...json(1, { result: { protocolVersion: "2025-06-18" } }),
          headers: { "mcp-session-id": sessionId },
        },
      ];

      await expect(connection.initialize(ProtocolVersions.V2025_06_18)).rejects.toMatchObject({
        code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      });
      expect(shortRequests.requests).toHaveLength(1);
    },
  );

  it("fails the handshake when the upstream refuses the initialized message", async () => {
    shortRequests.answers = [
      json(1, { result: { protocolVersion: "2025-06-18" } }),
      { status: 500 },
    ];

    await expect(connection.initialize(ProtocolVersions.V2025_06_18)).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
    });
  });

  it("says a 404 is a lost session only when there was a session id", async () => {
    await expect(call({ status: 404 })).rejects.toMatchObject({ code: ErrorCodes.NOT_FOUND });

    calls.answers = [{ status: 404 }];
    const withoutId = { ...SESSION, upstreamSessionId: null };
    await expect(connection.callTool(withoutId, CALL, listener)).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
    });
  });

  it("passes on only finite progress numbers for its own token", async () => {
    await call(
      events(
        progressed({ progressToken: "p-1", progress: 1, total: 2, message: "text" }),
        progressed({ progressToken: "p-1", progress: "2" }),
        progressed({ progressToken: "p-2", progress: 3 }),
        progressed({ progressToken: "p-1", progress: 4, total: "many" }),
        { method: "notifications/message", params: { data: "a log line" } },
        RESULT,
      ),
    );

    expect(started).toBe(1);
    expect(progress).toEqual([
      { progress: 1, total: 2 },
      { progress: 4, total: null },
    ]);
  });

  it("answers server requests up to its limit, then gives up", async () => {
    const ask = (id: number) => ({ id, method: "sampling/createMessage" });

    await expect(call(events(ask(1), ask(2), RESULT))).resolves.toMatchObject({ kind: "result" });
    expect(calls.requests).toHaveLength(3);

    await expect(call(events(ask(1), ask(2), ask(3), RESULT))).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
    });
  });

  it.each([
    ["as JSON", json("agent-1", { result: { text: "x".repeat(5_000) } })],
    ["as an event", events({ id: "agent-1", result: { text: "x".repeat(5_000) } })],
  ])("refuses a message over the limit %s", async (_name, answer) => {
    await expect(call(answer)).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
    });
  });

  it.each([
    [-32000, -32603],
    [-32001, -32603],
    [-32099, -32603],
    [-31999, -31999],
    [-32100, -32100],
    [-32602, -32602],
  ])("passes the upstream error code %i on as %i", async (code, expected) => {
    await expect(
      call(json("agent-1", { error: { code, message: "no", data: { approval_id: "x" } } })),
    ).resolves.toEqual({ kind: "error", code: expected, message: "no" });
  });

  it("closes every operation, and opens none afterwards", async () => {
    await call(json("agent-1", { result: {} }));
    await connection.cancel(SESSION, "agent-1");

    connection.close();

    expect([calls.closed, shortRequests.closed]).toEqual([1, 1]);
    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.UPSTREAM_UNREACHABLE });
    expect(calls.targets).toHaveLength(1);
  });
});

it("refuses a list page with more than 1,000 tools", async () => {
  const tools = (count: number) => json(1, { result: { tools: Array<number>(count).fill(0) } });
  shortRequests.answers = [tools(1_001)];

  await expect(connection.listTools(SESSION, null)).rejects.toMatchObject({
    code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
  });
});

it("drops the answers to its own refusals and notifications, so their sockets close", async () => {
  const ask = (id: number) => ({ id, method: "sampling/createMessage" });

  await call(events(ask(1), ask(2), RESULT));
  await connection.cancel(SESSION, "agent-1");

  expect(calls.requests.map(({ discardsBody }) => discardsBody)).toEqual([undefined, true, true]);
  expect(shortRequests.requests.map(({ discardsBody }) => discardsBody)).toEqual([true]);
});
