import { ErrorCodes } from "@vetoflux/errors";
import {
  TransportFailures,
  UpstreamRequestError,
  type IGuardedOperation,
  type IGuardedRequest,
  type IGuardedTarget,
} from "@vetoflux/mcp-transport";
import { beforeEach, describe, expect, it } from "vitest";
import type { IMcpSession } from "../../../application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  ICallProgress,
  IUpstreamCall,
  McpRequestId,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { ProtocolVersions } from "../../../domain/enums/protocol-version.enum.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { StreamableHttpConnection } from "./streamable-http-connection.ts";

const SESSION: IMcpSession = {
  upstreamSessionId: "session-1",
  protocolVersion: ProtocolVersions.V2025_06_18,
  idKey: new Uint8Array(32).fill(1),
};
const CALL: IUpstreamCall = {
  requestId: "agent-1",
  name: "echo",
  arguments: null,
  progressToken: "p-1",
};

// Stand for the id and the progress token of the request that is being answered.
const ASKED_ID = "<asked-id>";
const ASKED_TOKEN = "<asked-token>";

interface ISentMessage {
  readonly id?: string;
  readonly params?: {
    readonly requestId?: string;
    readonly _meta?: { readonly progressToken: string };
  };
}

const sentBy = ({ body }: IGuardedRequest): ISentMessage => JSON.parse(body ?? "") as ISentMessage;

interface IScriptedAnswer {
  readonly failure?: Error;
  /** Never answers. */
  readonly hangs?: boolean;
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
        const next = this.answers.shift() ?? {};
        if (next.hangs === true) {
          return new Promise(() => undefined);
        }
        if (next.failure !== undefined) {
          return Promise.reject(next.failure);
        }
        const { status = 200, headers = {}, body: script = "" } = next;
        const { id = "", params } = sentBy(request);
        const body = script
          .replaceAll(ASKED_ID, id)
          .replaceAll(ASKED_TOKEN, params?._meta?.progressToken ?? "");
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
    takeAnswerBytes: () => true,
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
const RESULT = { id: ASKED_ID, result: { ok: true } };

function call(...answers: IScriptedAnswer[]) {
  calls.answers = answers;
  return connection.callTool(SESSION, CALL, listener);
}

describe("StreamableHttpConnection", () => {
  it("does not wait for a refusal the upstream never accepts, and opens no second one", async () => {
    const asked = events({ id: "srv-1", method: "ping" }, { id: "srv-2", method: "ping" }, RESULT);

    const answer = await call(asked, { hangs: true }, { hangs: true });

    expect(answer).toMatchObject({ kind: "result" });
    expect(calls.requests).toHaveLength(2);
  });

  it.each([TransportFailures.TLS_FAILED, TransportFailures.BLOCKED_ADDRESS])(
    "returns the answer of a call when our refusal of a server request fails with %s",
    async (failure) => {
      const asked = events({ id: "srv-1", method: "ping" }, RESULT);

      const answer = await call(asked, { failure: new UpstreamRequestError(failure) });

      expect(answer).toMatchObject({ kind: "result" });
    },
  );

  it("keeps the credential on the upstream's own origin", async () => {
    await call(json(ASKED_ID, { result: {} }));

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
      json(ASKED_ID, { result: { tools: [], nextCursor: "two" } }),
      json(ASKED_ID, { result: { tools: [], nextCursor: null } }),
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
    // Counted in bytes, so that the sealed cursor stays short enough for the agent to send back.
    ["a cursor over 1,024 bytes", { tools: [], nextCursor: "\u00e9".repeat(513) }],
  ])("refuses a list with %s", async (_name, result) => {
    shortRequests.answers = [json(ASKED_ID, { result })];

    await expect(connection.listTools(SESSION, null)).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
    });
  });

  it.each(["", "two words", "caf\u00e9", "s".repeat(1025)])(
    "refuses the session id %j",
    async (sessionId) => {
      shortRequests.answers = [
        {
          ...json(ASKED_ID, { result: { protocolVersion: "2025-06-18" } }),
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
      json(ASKED_ID, { result: { protocolVersion: "2025-06-18" } }),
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
        progressed({ progressToken: ASKED_TOKEN, progress: 1, total: 2, message: "text" }),
        progressed({ progressToken: ASKED_TOKEN, progress: "2" }),
        progressed({ progressToken: "p-2", progress: 3 }),
        progressed({ progressToken: ASKED_TOKEN, progress: 4, total: "many" }),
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
    ["as JSON", json(ASKED_ID, { result: { text: "x".repeat(5_000) } })],
    ["as an event", events({ id: ASKED_ID, result: { text: "x".repeat(5_000) } })],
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
      call(json(ASKED_ID, { error: { code, message: "no", data: { approval_id: "x" } } })),
    ).resolves.toEqual({ kind: "error", code: expected, message: "no" });
  });

  it("closes every operation, and opens none afterwards", async () => {
    await call(json(ASKED_ID, { result: {} }));
    await connection.cancel(SESSION, "agent-1");

    connection.close();

    expect([calls.closed, shortRequests.closed]).toEqual([1, 1]);
    await expect(call()).rejects.toMatchObject({ code: ErrorCodes.UPSTREAM_UNREACHABLE });
    expect(calls.targets).toHaveLength(1);
  });
});

it("refuses a list page with more than 1,000 tools", async () => {
  const tools = (count: number) =>
    json(ASKED_ID, { result: { tools: Array<number>(count).fill(0) } });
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

describe("the ids an upstream sees", () => {
  const done = json(ASKED_ID, { result: { tools: [] } });

  async function idOfCall(requestId: McpRequestId, session = SESSION): Promise<unknown> {
    calls.answers = [done];
    await connection.callTool(session, { ...CALL, requestId }, listener);
    return sentBy(calls.requests.at(-1) as IGuardedRequest).id;
  }

  it("sends neither the agent's request id nor its progress token upstream", async () => {
    const call = { ...CALL, requestId: "id-marker", progressToken: "token-marker" };
    calls.answers = [done, done];

    await connection.callTool(SESSION, call, listener);
    await connection.callTool(SESSION, call, listener);
    await connection.cancel(SESSION, "id-marker");

    const sent = [...calls.requests, ...shortRequests.requests].map(({ body }) => body).join("");
    expect(sent).not.toContain("marker");
    const [first, second] = calls.requests.map((request) => sentBy(request).params?._meta);
    expect(first?.progressToken).toMatch(/^[0-9a-f-]{36}$/);
    expect(first?.progressToken).not.toBe(second?.progressToken);
  });

  it("gives each agent id and each session an upstream id of its own", async () => {
    const other = { ...SESSION, idKey: new Uint8Array(32).fill(2) };
    const ids = [
      await idOfCall("1"),
      await idOfCall(1),
      await idOfCall("2"),
      await idOfCall("1", other),
    ];

    expect(new Set(ids).size).toBe(4);
    ids.forEach((id) => {
      expect(id).toMatch(/^vf-[\w-]{43}$/);
    });
  });

  it("names the same upstream id in a call and in its cancellation", async () => {
    const id = await idOfCall(7);

    await connection.cancel({ ...SESSION }, 7);

    expect(sentBy(shortRequests.requests[0] as IGuardedRequest).params?.requestId).toBe(id);
  });

  it("a call and a list open at the same time have different ids", async () => {
    shortRequests.answers = [done, done];
    await connection.listTools(SESSION, null);
    await connection.listTools(SESSION, null);

    const lists = shortRequests.requests.map((request) => sentBy(request).id);

    expect(new Set([...lists, await idOfCall(1)]).size).toBe(3);
    lists.forEach((id) => {
      expect(id).toMatch(/^vfg-/);
    });
  });
});
