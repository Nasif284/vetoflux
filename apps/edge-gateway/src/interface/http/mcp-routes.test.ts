import { connect, type Socket } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { ErrorCodes, type DomainError, type ErrorCode } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_ID,
  aTool,
  UPSTREAM_ID,
  WORKSPACE_ID,
} from "../../../test/builders/workspace-config.builder.ts";
import { FakeAnswerBytes } from "../../../test/fakes/services/fake-answer-bytes.ts";
import { FakeRequestLimits } from "../../../test/fakes/services/fake-request-limits.ts";
import { FakeAuthorizeAgent } from "../../../test/fakes/use-cases/fake-authorize-agent.ts";
import { FakeCallTool } from "../../../test/fakes/use-cases/fake-call-tool.ts";
import { FakeCancelCall } from "../../../test/fakes/use-cases/fake-cancel-call.ts";
import { FakeCheckMcpSession } from "../../../test/fakes/use-cases/fake-check-mcp-session.ts";
import { FakeCheckReadiness } from "../../../test/fakes/use-cases/fake-check-readiness.ts";
import { FakeListTools } from "../../../test/fakes/use-cases/fake-list-tools.ts";
import { FakeOpenMcpSession } from "../../../test/fakes/use-cases/fake-open-mcp-session.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { createHttpServer } from "./http-server.ts";
import { RequestDrain } from "./request-drain.ts";

// Built at run time, so no literal here looks like a real key to a secret scanner.
const KEY = `vf_live_${"Zq7-_".repeat(9).slice(0, 43)}`;
const TOOL = aTool();
const CAUSE = "upstream-cause-marker";

let authorizeAgent: FakeAuthorizeAgent;
let openMcpSession: FakeOpenMcpSession;
let checkMcpSession: FakeCheckMcpSession;
let listTools: FakeListTools;
let callTool: FakeCallTool;
let cancelCall: FakeCancelCall;
let app: FastifyInstance;
let output: string[];
let sockets: Socket[];
let releases: (() => void)[];

beforeEach(() => {
  authorizeAgent = new FakeAuthorizeAgent();
  openMcpSession = new FakeOpenMcpSession();
  checkMcpSession = new FakeCheckMcpSession();
  listTools = new FakeListTools();
  callTool = new FakeCallTool();
  cancelCall = new FakeCancelCall();
  output = [];
  sockets = [];
  releases = [];
  const logger = createLogger({
    service: "edge-gateway",
    level: "debug",
    destination: {
      write: (line) => {
        output.push(line);
      },
    },
  });
  app = createHttpServer({
    authorizeAgent,
    checkReadiness: new FakeCheckReadiness(),
    openMcpSession,
    checkMcpSession,
    listTools,
    callTool,
    cancelCall,
    drain: new RequestDrain(),
    requestLimits: new FakeRequestLimits(),
    answerBytes: new FakeAnswerBytes(),
    logger,
  });
});

afterEach(async () => {
  releases.forEach((release) => {
    release();
  });
  sockets.forEach((socket) => socket.destroy());
  await app.close();
});

type Headers = Record<string, string>;

function baseHeaders(extra: Headers = {}): Headers {
  return { authorization: `Bearer ${KEY}`, "content-type": "application/json", ...extra };
}

async function post(payload: string, headers: Headers = {}): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: "/mcp/github",
    // Set by hand, because inject leaves it out for an empty body and real clients do not.
    headers: baseHeaders({ "content-length": String(Buffer.byteLength(payload)), ...headers }),
    payload,
  });
}

function rpc(method: string, params?: unknown, id: unknown = 1): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

function notification(method: string, params?: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", method, params });
}

const INITIALIZE = rpc("initialize", { protocolVersion: "2025-06-18" });
const PING = rpc("ping");
const TOOLS_LIST = rpc("tools/list");
const TOOLS_CALL = rpc("tools/call", { name: TOOL.name });
const INITIALIZED = notification("notifications/initialized");
const CANCELLED = notification("notifications/cancelled", { requestId: 1 });

function useCaseCalls(): number {
  return [openMcpSession, checkMcpSession, listTools, callTool, cancelCall].reduce(
    (total, fake) => total + fake.inputs.length,
    0,
  );
}

function failEveryUseCase(error: Error): void {
  for (const fake of [openMcpSession, checkMcpSession, listTools, callTool, cancelCall]) {
    fake.error = error;
  }
}

function expectPlainError(response: LightMyRequestResponse, status: number, code: ErrorCode): void {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain("application/json");
  expect(response.json()).toStrictEqual({
    error: expect.objectContaining({
      code,
      rule_id: null,
      request_id: response.headers["x-request-id"],
    }) as unknown,
  });
}

function expectAccepted(response: LightMyRequestResponse): void {
  expect(response.statusCode).toBe(202);
  expect(response.body).toBe("");
}

function rpcError(
  error: DomainError,
  number: number,
  retryable: boolean,
  requestId: unknown,
): unknown {
  return {
    jsonrpc: "2.0",
    id: 1,
    error: {
      code: number,
      message: error.message,
      data: { code: error.code, rule_id: null, request_id: requestId, retryable },
    },
  };
}

interface IServerEvent {
  readonly event: string;
  readonly data: Record<string, unknown>;
}

function eventsOf(body: string): IServerEvent[] {
  return body
    .split("\n\n")
    .filter((block) => block !== "")
    .map((block) => {
      const lines = block.split("\n");
      const field = (name: string): string | undefined =>
        lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
      return {
        event: field("event") ?? "message",
        data: JSON.parse(field("data") ?? "null") as Record<string, unknown>,
      };
    });
}

function expectStream(response: LightMyRequestResponse): void {
  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toContain("text/event-stream");
  expect(response.headers["cache-control"]).toBe("no-store");
}

function completedLines(): Record<string, unknown>[] {
  return output
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line["msg"] === "request completed");
}

async function listen(): Promise<number> {
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the server has no TCP port");
  }
  return address.port;
}

/** Sends a whole request over a real connection, which the test can then drop. */
async function sendOverSocket(
  payload: string,
): Promise<{ socket: Socket; answered: Promise<void> }> {
  const port = await listen();
  const socket = connect(port, "127.0.0.1");
  sockets.push(socket);
  const answered = new Promise<void>((resolve) => {
    socket.once("data", () => {
      resolve();
    });
  });
  const head = [
    "POST /mcp/github HTTP/1.1",
    "Host: localhost",
    `Authorization: Bearer ${KEY}`,
    "Content-Type: application/json",
    `Content-Length: ${String(Buffer.byteLength(payload))}`,
    "",
    "",
  ];
  socket.write(head.join("\r\n") + payload);
  return { socket, answered };
}

async function fetchOverHttp(payload: string): Promise<Response> {
  const port = await listen();
  return fetch(`http://127.0.0.1:${String(port)}/mcp/github`, {
    method: "POST",
    headers: baseHeaders(),
    body: payload,
    signal: AbortSignal.timeout(3000),
  });
}

describe("POST /mcp/:upstream refuses a body", () => {
  async function expectRefused(payload: string, headers: Headers = {}): Promise<void> {
    const response = await post(payload, headers);

    expectPlainError(response, 400, ErrorCodes.VALIDATION_FAILED);
    expect(response.body).not.toContain(KEY);
    expect(useCaseCalls()).toBe(0);
  }

  const call = (params: string): string =>
    `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":${params}}`;
  const nested = (arrays: number): string =>
    call(`{"name":"t","arguments":{"a":${"[".repeat(arrays)}${"]".repeat(arrays)}}}`);
  const zeros = (count: number): string =>
    call(`{"name":"t","arguments":{"a":[${Array<number>(count).fill(0).join(",")}]}}`);

  it.each([
    ["invalid JSON", "{not json"],
    ["an empty body", ""],
    ["a duplicate top-level key", '{"jsonrpc":"2.0","id":1,"method":"ping","method":"ping"}'],
    ["a duplicate key in params", call('{"name":"a","name":"b"}')],
    ["a duplicate key deep in arguments", call('{"name":"a","arguments":{"x":[{"y":1,"y":2}]}}')],
    [
      "a duplicate key written with an escape",
      call('{"name":"a","arguments":{"a":1,"\\u0061":2}}'),
    ],
    ["over 100 levels", nested(98)],
    ["over 10,000 values", zeros(10_001)],
    ["a number too large to hold", call('{"name":"t","arguments":{"limit":1e400}}')],
    ["a negative one", call('{"name":"t","arguments":{"a":[{"limit":-1e400}]}}')],
    ["an integer that would be rounded", call('{"name":"t","arguments":{"id":9007199254740993}}')],
    ["a batch array", `[${PING}]`],
    ["an empty array", "[]"],
    ["a string", '"ping"'],
    ["a number", "1"],
    ["null", "null"],
    ["no jsonrpc", '{"id":1,"method":"ping"}'],
    ["jsonrpc 1.0", '{"jsonrpc":"1.0","id":1,"method":"ping"}'],
    ["jsonrpc as a number", '{"jsonrpc":2.0,"id":1,"method":"ping"}'],
    ["no method", '{"jsonrpc":"2.0","id":1}'],
    ["a number as method", '{"jsonrpc":"2.0","id":1,"method":5}'],
    ["a null id", rpc("ping", undefined, null)],
    ["a boolean id", rpc("ping", undefined, true)],
    ["an object id", rpc("ping", undefined, {})],
    ["a fractional id", rpc("ping", undefined, 1.5)],
    ["an empty string id", rpc("ping", undefined, "")],
    ["a string id over 256 characters", rpc("ping", undefined, "i".repeat(257))],
  ])("answers 400 for %s", async (_name, payload) => {
    await expectRefused(payload);
  });

  it.each(["initialize", "ping", "tools/list", "tools/call"])(
    "answers 400 for %s without an id",
    async (method) => {
      await expectRefused(notification(method, { protocolVersion: "2025-06-18", name: "t" }));
    },
  );

  it.each(["notifications/initialized", "notifications/cancelled", "notifications/foo"])(
    "answers 400 for %s with an id",
    async (method) => {
      await expectRefused(rpc(method, { requestId: 1 }));
    },
  );

  it.each([
    ["an array", "[]"],
    ["a string", '"x"'],
    ["a number", "1"],
    ["null", "null"],
  ])("answers 400 when params is %s", async (_name, params) => {
    await expectRefused(`{"jsonrpc":"2.0","id":1,"method":"ping","params":${params}}`);
  });

  it.each([
    ["initialize without params", rpc("initialize")],
    ["initialize without protocolVersion", rpc("initialize", { capabilities: {} })],
    ["a number as protocolVersion", rpc("initialize", { protocolVersion: 20250618 })],
    ["an empty protocolVersion", rpc("initialize", { protocolVersion: "" })],
    ["a protocolVersion over 64", rpc("initialize", { protocolVersion: "v".repeat(65) })],
    ["a number as cursor", rpc("tools/list", { cursor: 5 })],
    ["a null cursor", rpc("tools/list", { cursor: null })],
    ["an empty cursor", rpc("tools/list", { cursor: "" })],
    ["a cursor over 2048", rpc("tools/list", { cursor: "c".repeat(2049) })],
    ["tools/call without params", rpc("tools/call")],
    ["tools/call without a name", rpc("tools/call", { arguments: {} })],
    ["a number as name", rpc("tools/call", { name: 5 })],
    ["an empty name", rpc("tools/call", { name: "" })],
    ["a name over 128", rpc("tools/call", { name: "n".repeat(129) })],
    ["an array as arguments", rpc("tools/call", { name: "t", arguments: [] })],
    ["a string as arguments", rpc("tools/call", { name: "t", arguments: "{}" })],
    ["null arguments", rpc("tools/call", { name: "t", arguments: null })],
    ...["", "p".repeat(257), 1.5, true, null, {}].map((progressToken): [string, string] => [
      `a progress token ${JSON.stringify(progressToken).slice(0, 12)}`,
      rpc("tools/call", { name: "t", _meta: { progressToken } }),
    ]),
    ["a cancel without params", notification("notifications/cancelled")],
    ["a cancel without requestId", notification("notifications/cancelled", { reason: "x" })],
    ...[true, null, 1.5, {}].map((requestId): [string, string] => [
      `a cancel of request ${JSON.stringify(requestId)}`,
      notification("notifications/cancelled", { requestId }),
    ]),
  ])("answers 400 for %s", async (_name, payload) => {
    await expectRefused(payload);
  });

  const escapedKey = `\\u0076${KEY.slice(1)}`;

  it.each([
    ["a tool argument", rpc("tools/call", { name: "t", arguments: { a: [{ b: KEY }] } })],
    ["inside a longer string", rpc("tools/call", { name: "t", arguments: { a: `k=${KEY};` } })],
    ["an object key", rpc("tools/call", { name: "t", arguments: { [KEY]: 1 } })],
    ["the tool name", rpc("tools/call", { name: KEY })],
    ["the request id", rpc("ping", undefined, KEY)],
    ["the cursor", rpc("tools/list", { cursor: KEY })],
    ["an ignored field", rpc("initialize", { protocolVersion: "v", clientInfo: { name: KEY } })],
    ["a cancel reason", notification("notifications/cancelled", { requestId: 1, reason: KEY })],
    ["an unknown method", rpc(KEY)],
    ["an escaped string", call(`{"name":"t","arguments":{"a":"${escapedKey}"}}`)],
    ["an escaped key", call(`{"name":"t","arguments":{"${escapedKey}":1}}`)],
  ])("refuses a request body that contains the agent key: %s", async (_name, payload) => {
    await expectRefused(payload);
  });

  it.each(["text/plain", "application/xml", "application/x-www-form-urlencoded"])(
    "answers 400 for the content type %s",
    async (contentType) => {
      await expectRefused(PING, { "content-type": contentType });
    },
  );

  it("answers 413 over 4 MiB without calling a use case", async () => {
    const response = await post("x".repeat(4 * 1024 * 1024 + 1));

    expectPlainError(response, 413, ErrorCodes.PAYLOAD_TOO_LARGE);
    expect(useCaseCalls()).toBe(0);
  });

  it.each([
    ["100 levels", nested(97)],
    ["9,000 values", zeros(9_000)],
    ["a name of 128", rpc("tools/call", { name: "n".repeat(128) })],
    [
      "a progress token of 256",
      rpc("tools/call", { name: "t", _meta: { progressToken: "p".repeat(256) } }),
    ],
    ["a string id of 256", rpc("tools/call", { name: "t" }, "i".repeat(256))],
  ])("accepts %s", async (_name, payload) => {
    const response = await post(payload);

    expect(response.statusCode).toBe(200);
    expect(callTool.inputs).toHaveLength(1);
  });

  it("accepts a content type with a charset", async () => {
    const response = await post(PING, { "content-type": "application/json; charset=utf-8" });

    expect(response.statusCode).toBe(200);
    expect(checkMcpSession.inputs).toHaveLength(1);
  });
});

describe("headers of an MCP request", () => {
  it.each(["2024-11-05", "2026-07-28", "junk"])(
    "answers 400 for the unsupported protocol version %s",
    async (version) => {
      for (const payload of [PING, TOOLS_LIST, TOOLS_CALL, INITIALIZED, CANCELLED]) {
        const response = await post(payload, { "mcp-protocol-version": version });

        expectPlainError(response, 400, ErrorCodes.VALIDATION_FAILED);
      }
      expect(useCaseCalls()).toBe(0);
    },
  );

  it.each(["2025-06-18", "2025-03-26"])("accepts the protocol version %s", async (version) => {
    const response = await post(PING, { "mcp-protocol-version": version });

    expect(response.statusCode).toBe(200);
  });

  it("does not check the protocol version header for initialize", async () => {
    const response = await post(INITIALIZE, { "mcp-protocol-version": "2099-01-01" });

    expect(response.statusCode).toBe(200);
    expect(openMcpSession.inputs).toHaveLength(1);
  });

  it.each([
    ["empty", ""],
    ["over 128 characters", "s".repeat(129)],
    ["not ASCII", "caf\u00e9"],
    ["holding a tab", "a\tb"],
  ])("answers 400 for a session label that is %s", async (_name, label) => {
    const response = await post(TOOLS_CALL, { "x-vetoflux-session": label });

    expectPlainError(response, 400, ErrorCodes.VALIDATION_FAILED);
    expect(callTool.inputs).toEqual([]);
  });

  it.each(["a", "run 7 ~!", "s".repeat(128)])("passes the session label %s", async (label) => {
    await post(TOOLS_CALL, { "x-vetoflux-session": label });

    expect(callTool.inputs[0]?.sessionLabel).toBe(label);
  });

  it("passes a null session label when the agent sends none", async () => {
    await post(TOOLS_CALL);

    expect(callTool.inputs[0]?.sessionLabel).toBeNull();
  });

  const sessionMethods = [
    ["ping", PING, () => checkMcpSession.inputs],
    ["notifications/initialized", INITIALIZED, () => checkMcpSession.inputs],
    ["notifications/cancelled", CANCELLED, () => cancelCall.inputs],
    ["tools/list", TOOLS_LIST, () => listTools.inputs],
    ["tools/call", TOOLS_CALL, () => callTool.inputs],
  ] as const;

  it.each(sessionMethods)("passes the session token of %s", async (_name, payload, inputs) => {
    await post(payload, { "mcp-session-id": "sent-token" });
    await post(payload);

    expect(inputs().map((input) => input.sessionToken)).toEqual(["sent-token", null]);
    expect(inputs()[0]?.access.agent.id).toBe(AGENT_ID);
    expect(inputs()[0]?.access.upstream.id).toBe(UPSTREAM_ID);
  });

  it.each(sessionMethods)(
    "answers 404 for an unknown session on %s",
    async (_n, payload, inputs) => {
      failEveryUseCase(EdgeGatewayErrors.sessionNotFound());

      const response = await post(payload, { "mcp-session-id": "old-token" });

      expectPlainError(response, 404, ErrorCodes.NOT_FOUND);
      expect(inputs()).toHaveLength(1);
    },
  );

  it.each(sessionMethods)("answers 400 when %s has no session", async (_n, payload, inputs) => {
    failEveryUseCase(EdgeGatewayErrors.requestInvalid());

    const response = await post(payload);

    expectPlainError(response, 400, ErrorCodes.VALIDATION_FAILED);
    expect(inputs()).toHaveLength(1);
  });

  const allowed = ["content-type", "content-length", "date", "connection", "transfer-encoding"];
  const extraHeaders = (response: LightMyRequestResponse): string[] =>
    Object.keys(response.headers)
      .filter((name) => !allowed.includes(name))
      .sort();

  it.each([
    ["initialize", INITIALIZE, ["mcp-session-id", "x-request-id"]],
    ["ping", PING, ["x-request-id"]],
    ["tools/list", TOOLS_LIST, ["x-request-id"]],
    ["tools/call", TOOLS_CALL, ["x-request-id"]],
    ["a notification", INITIALIZED, ["x-request-id"]],
  ])("adds no other header and reflects none for %s", async (_name, payload, expected) => {
    const response = await post(payload, {
      "mcp-session-id": "reflected-marker-1",
      "x-vetoflux-session": "reflected-marker-2",
      "x-custom": "reflected-marker-3",
    });

    expect(response.statusCode).toBeLessThan(300);
    expect(extraHeaders(response)).toEqual(expected);
    expect(JSON.stringify(response.headers) + response.body).not.toContain("reflected-marker");
  });
});

describe("initialize", () => {
  it("answers with the gateway's own result and the session token", async () => {
    const payload = rpc("initialize", {
      protocolVersion: "2099-01-01",
      capabilities: { sampling: {} },
      clientInfo: { name: "agent", version: "9" },
      extra: true,
    });

    const response = await post(payload);

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.headers["mcp-session-id"]).toBe(openMcpSession.result.sessionToken);
    expect(response.json()).toStrictEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "vetoflux-gateway", version: "1" },
      },
    });
    expect(openMcpSession.inputs[0]?.protocolVersion).toBe("2099-01-01");
    expect(openMcpSession.inputs[0]?.access.agent.id).toBe(AGENT_ID);
    expect(openMcpSession.inputs[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(useCaseCalls()).toBe(1);
  });

  it("passes a protocolVersion of 64 characters", async () => {
    await post(rpc("initialize", { protocolVersion: "v".repeat(64) }));

    expect(openMcpSession.inputs[0]?.protocolVersion).toBe("v".repeat(64));
  });
});

describe("ping and notifications", () => {
  it.each([1, "1", 0, -7, "abc"])("answers ping with the id %j unchanged", async (id) => {
    const response = await post(rpc("ping", {}, id));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ jsonrpc: "2.0", id, result: {} });
    expect(checkMcpSession.inputs).toHaveLength(1);
  });

  it("answers 202 to notifications/initialized after the session check", async () => {
    const response = await post(INITIALIZED);

    expectAccepted(response);
    expect(checkMcpSession.inputs).toHaveLength(1);
    expect(useCaseCalls()).toBe(1);
  });

  it.each([5, "5"])("cancels the request %j and answers 202", async (requestId) => {
    const response = await post(
      notification("notifications/cancelled", { requestId, reason: "no longer needed" }),
    );

    expectAccepted(response);
    expect(cancelCall.inputs).toHaveLength(1);
    expect(cancelCall.inputs[0]?.requestId).toBe(requestId);
  });

  it("answers 202 to an unknown notification without calling a use case", async () => {
    const response = await post(notification("notifications/foo", { a: 1 }));

    expectAccepted(response);
    expect(useCaseCalls()).toBe(0);
  });

  it.each(["resources/list", "method-marker/list", "tools/Call", "constructor", "__proto__"])(
    "answers -32601 for the method %s without a session check",
    async (method) => {
      const response = await post(rpc(method));

      expect(response.statusCode).toBe(200);
      expect(response.json()).toStrictEqual({
        jsonrpc: "2.0",
        id: 1,
        error: { code: -32601, message: "Method not found" },
      });
      expect(useCaseCalls()).toBe(0);
    },
  );
});

describe("tools/list", () => {
  const tools = [{ name: "search_issues", inputSchema: { type: "object" } }];

  it("returns the tools without nextCursor on the last page", async () => {
    listTools.result = { tools, nextCursor: null };

    const response = await post(TOOLS_LIST);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ jsonrpc: "2.0", id: 1, result: { tools } });
    expect(listTools.inputs[0]?.cursor).toBeNull();
    expect(listTools.inputs[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("passes the cursor and returns the next one", async () => {
    listTools.result = { tools, nextCursor: "page-3" };
    const cursor = "c".repeat(2048);

    const response = await post(rpc("tools/list", { cursor }));

    expect(listTools.inputs[0]?.cursor).toBe(cursor);
    expect(response.json()).toStrictEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { tools, nextCursor: "page-3" },
    });
  });
});

describe("tools/call", () => {
  it("lets the use case check the same key and upstream again", async () => {
    await post(TOOLS_CALL);
    const recheck = callTool.inputs[0]?.recheckAccess;
    authorizeAgent.inputs.length = 0;

    await expect(recheck?.()).resolves.toMatchObject({ agent: { id: AGENT_ID } });
    expect(authorizeAgent.inputs).toEqual([{ presentedKey: KEY, upstreamName: "github" }]);

    authorizeAgent.error = EdgeGatewayErrors.agentKeyInvalid();
    await expect(recheck?.()).rejects.toMatchObject({ code: ErrorCodes.KEY_INVALID });
  });

  it("gives the use case the request id that is answered in x-request-id", async () => {
    const sent = { "x-request-id": "sent-by-the-agent" };

    const responses = [await post(TOOLS_CALL, sent), await post(TOOLS_CALL, sent)];

    const answered = responses.map((response) => response.headers["x-request-id"]);
    expect(callTool.inputs.map((input) => input.requestId)).toEqual(answered);
    expect(new Set(answered).size).toBe(2);
  });

  it("passes the call with no type changed and returns the result", async () => {
    const args = { text: "1", count: 1, flag: "true", none: null, extra: { deep: [1, "2"] } };
    callTool.answer = { kind: "result", result: { content: [{ type: "text", text: "done" }] } };

    const response = await post(
      rpc(
        "tools/call",
        { name: TOOL.name, arguments: args, _meta: { progressToken: 7, x: 1 } },
        "1",
      ),
    );

    expect(callTool.inputs[0]?.call).toStrictEqual({
      requestId: "1",
      name: TOOL.name,
      arguments: args,
      progressToken: 7,
    });
    expect(callTool.inputs[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.json()).toStrictEqual({
      jsonrpc: "2.0",
      id: "1",
      result: { content: [{ type: "text", text: "done" }] },
    });
  });

  it("passes null for absent arguments and progress token", async () => {
    await post(rpc("tools/call", { name: TOOL.name, _meta: { other: 1 } }));

    expect(callTool.inputs[0]?.call).toStrictEqual({
      requestId: 1,
      name: TOOL.name,
      arguments: null,
      progressToken: null,
    });
  });

  it("returns an upstream error with HTTP 200", async () => {
    callTool.answer = { kind: "error", code: -32602, message: "bad arguments" };

    const response = await post(TOOLS_CALL);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({
      jsonrpc: "2.0",
      id: 1,
      error: { code: -32602, message: "bad arguments" },
    });
  });
});

const DECISIONS = [
  ["a blocked call", () => EdgeGatewayErrors.policyBlocked(), -32001, false],
  ["a held tool", () => EdgeGatewayErrors.toolHeld(), -32005, false],
  ["a disabled tool", () => EdgeGatewayErrors.toolDisabled(), -32008, false],
  [
    "an unreachable upstream",
    () => EdgeGatewayErrors.upstreamUnreachable(new Error(CAUSE)),
    -32009,
    true,
  ],
  [
    "an unfinished call",
    () => EdgeGatewayErrors.upstreamCallUnfinished(new Error(CAUSE)),
    -32009,
    false,
  ],
  [
    "a refused answer",
    () => EdgeGatewayErrors.upstreamInvalidResponse(new Error(CAUSE)),
    -32010,
    false,
  ],
  ["a refused credential", () => EdgeGatewayErrors.credentialRejected(), -32011, false],
] as const;

describe("errors from the use cases", () => {
  const withAnswer = [
    ["initialize", INITIALIZE],
    ["tools/list", TOOLS_LIST],
    ["tools/call", TOOLS_CALL],
  ] as const;

  it.each(DECISIONS)("answers %s as a JSON-RPC error", async (_name, make, number, retryable) => {
    const error = make();
    failEveryUseCase(error);

    for (const [, payload] of withAnswer) {
      const response = await post(payload);

      expect(response.statusCode).toBe(200);
      expect(response.headers["mcp-session-id"]).toBeUndefined();
      expect(response.json()).toStrictEqual(
        rpcError(error, number, retryable, response.headers["x-request-id"]),
      );
      expect(response.body).not.toContain(CAUSE);
    }
  });

  it.each(DECISIONS)("answers 202 to a cancellation that meets %s", async (_name, make) => {
    cancelCall.error = make();

    const response = await post(CANCELLED);

    expectAccepted(response);
    expect(cancelCall.inputs).toHaveLength(1);
  });

  const plain = [
    ["KEY_INVALID", EdgeGatewayErrors.agentKeyInvalid(), 401, ErrorCodes.KEY_INVALID],
    ["NOT_GRANTED", EdgeGatewayErrors.upstreamNotGranted(), 403, ErrorCodes.UPSTREAM_NOT_GRANTED],
    [
      "GATEWAY_UNAVAILABLE",
      EdgeGatewayErrors.gatewayUnavailable(new Error(CAUSE)),
      503,
      ErrorCodes.GATEWAY_UNAVAILABLE,
    ],
    ["an unexpected error", new TypeError(CAUSE), 503, ErrorCodes.GATEWAY_UNAVAILABLE],
  ] as const;

  it.each(plain)("keeps the plain HTTP answer for %s", async (_name, error, status, code) => {
    failEveryUseCase(error);

    for (const payload of [INITIALIZE, PING, TOOLS_LIST, TOOLS_CALL, CANCELLED]) {
      const response = await post(payload);

      expectPlainError(response, status, code);
      expect(response.body).not.toContain(CAUSE);
    }
    expect(useCaseCalls()).toBe(5);
  });
});

describe("event-stream answers", () => {
  const WITH_TOKEN = rpc("tools/call", { name: TOOL.name, _meta: { progressToken: "pt-1" } });

  beforeEach(() => {
    callTool.streams = true;
  });

  it("writes progress events and ends with the answer", async () => {
    callTool.progress = [
      { progress: 1, total: 3 },
      { progress: 2, total: null },
    ];

    const response = await post(WITH_TOKEN);

    expectStream(response);
    expect(response.body).toContain("event: message\ndata: ");
    const progress = (params: unknown): IServerEvent => ({
      event: "message",
      data: { jsonrpc: "2.0", method: "notifications/progress", params },
    });
    expect(eventsOf(response.body)).toStrictEqual([
      progress({ progressToken: "pt-1", progress: 1, total: 3 }),
      progress({ progressToken: "pt-1", progress: 2 }),
      { event: "message", data: { jsonrpc: "2.0", id: 1, result: { content: [] } } },
    ]);
  });

  it("drops progress, but never the final answer, for a slow reader", async () => {
    const text = "x".repeat(2 * 1024 * 1024);
    callTool.progress = Array.from({ length: 20_000 }, (_, step) => ({
      progress: step,
      total: null,
    }));
    callTool.answer = { kind: "result", result: { text } };

    // All of it is written at once, so nothing has been read when the limit is reached.
    const events = eventsOf((await post(WITH_TOKEN)).body);

    const progressBytes = JSON.stringify(events.slice(0, -1)).length;
    expect(progressBytes).toBeGreaterThan(512 * 1024);
    expect(progressBytes).toBeLessThan(1.1 * 1024 * 1024);
    expect(events.at(-1)?.data).toStrictEqual({ jsonrpc: "2.0", id: 1, result: { text } });
  });

  it("writes no progress when the agent sent no progress token", async () => {
    callTool.progress = [{ progress: 1, total: null }];

    const response = await post(TOOLS_CALL);

    expectStream(response);
    expect(eventsOf(response.body).map((event) => event.data)).toStrictEqual([
      { jsonrpc: "2.0", id: 1, result: { content: [] } },
    ]);
  });

  it("sends progress while the call is still running", async () => {
    callTool.progress = [{ progress: 1, total: null }];
    const release = callTool.gate.hold();
    releases.push(release);

    const response = await fetchOverHttp(WITH_TOKEN);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body?.getReader();
    const first = await reader?.read();
    const text = Buffer.from(first?.value ?? []).toString("utf8");
    release();

    expect(text).toContain("notifications/progress");
    expect(text).not.toContain('"result"');
  });

  it("ends a stream with the upstream's JSON-RPC error", async () => {
    callTool.answer = { kind: "error", code: -32602, message: "bad arguments" };

    const response = await post(TOOLS_CALL);

    expectStream(response);
    expect(eventsOf(response.body).at(-1)?.data).toStrictEqual({
      jsonrpc: "2.0",
      id: 1,
      error: { code: -32602, message: "bad arguments" },
    });
  });

  it.each([
    ...DECISIONS.map(([name, make, number, retryable]) => [name, make, number, retryable] as const),
    ["a forgotten session", () => EdgeGatewayErrors.sessionNotFound(), -32603, false] as const,
    [
      "an unavailable gateway",
      () => EdgeGatewayErrors.gatewayUnavailable(new Error(CAUSE)),
      -32603,
      true,
    ] as const,
  ])(
    "ends a started stream with a JSON-RPC error when the upstream fails: %s",
    async (_name, make, number, retryable) => {
      const error = make();
      callTool.error = error;

      const response = await post(TOOLS_CALL);

      expectStream(response);
      expect(eventsOf(response.body).map((event) => event.data)).toStrictEqual([
        rpcError(error, number, retryable, response.headers["x-request-id"]),
      ]);
      expect(response.body).not.toContain(CAUSE);
    },
  );

  it("ends a started stream with -32603 and no cause for an unknown error", async () => {
    callTool.error = new TypeError(CAUSE);

    const response = await post(TOOLS_CALL);

    expectStream(response);
    expect(eventsOf(response.body).at(-1)?.data).toMatchObject({
      id: 1,
      error: { code: -32603, data: { code: ErrorCodes.GATEWAY_UNAVAILABLE } },
    });
    expect(response.body).not.toContain(CAUSE);
  });
});

describe("the signal given to a use case", () => {
  const running = [
    ["initialize", INITIALIZE, () => openMcpSession],
    ["tools/list", TOOLS_LIST, () => listTools],
    ["tools/call", TOOLS_CALL, () => callTool],
  ] as const;

  async function disconnectDuring(
    payload: string,
    fake: FakeOpenMcpSession | FakeListTools | FakeCallTool,
  ): Promise<AbortSignal | undefined> {
    releases.push(fake.gate.hold());
    const called = fake.gate.nextCall();
    const { socket, answered } = await sendOverSocket(payload);
    await Promise.race([called, answered]);
    expect(fake.inputs).toHaveLength(1);
    const signal = fake.inputs[0]?.signal;
    await wait(20);
    expect(signal?.aborted).toBe(false);
    socket.destroy();
    return signal;
  }

  it.each(running)("aborts when the client disconnects during %s", async (_n, payload, fake) => {
    const signal = await disconnectDuring(payload, fake());

    await vi.waitFor(() => {
      expect(signal?.aborted).toBe(true);
    });
  });

  it("gives a cancellation none, because it must reach the upstream without its client", async () => {
    await post(CANCELLED);

    expect(cancelCall.inputs[0]).not.toHaveProperty("signal");
  });

  it("aborts when the client disconnects from a started stream", async () => {
    callTool.streams = true;

    const signal = await disconnectDuring(TOOLS_CALL, callTool);

    await vi.waitFor(() => {
      expect(signal?.aborted).toBe(true);
    });
  });

  it.each([
    ["a JSON answer", false],
    ["a stream", true],
  ])("does not abort after %s", async (_name, streams) => {
    callTool.streams = streams;

    const response = await fetchOverHttp(TOOLS_CALL);
    await response.text();
    await wait(50);

    expect(callTool.inputs).toHaveLength(1);
    expect(callTool.inputs[0]?.signal.aborted).toBe(false);
  });
});

describe("request log of an MCP request", () => {
  const AUTHORIZED = { workspace_id: WORKSPACE_ID, agent_id: AGENT_ID, upstream_id: UPSTREAM_ID };

  async function lineFor(payload: string): Promise<Record<string, unknown>> {
    await post(payload);
    expect(completedLines()).toHaveLength(1);
    return completedLines()[0] ?? {};
  }

  it.each([
    ["initialize", INITIALIZE, 200],
    ["ping", PING, 200],
    ["tools/list", TOOLS_LIST, 200],
    ["tools/call", TOOLS_CALL, 200],
    ["notifications/initialized", INITIALIZED, 202],
    ["notifications/cancelled", CANCELLED, 202],
  ])("names the method %s", async (method, payload, status) => {
    await expect(lineFor(payload)).resolves.toMatchObject({
      ...AUTHORIZED,
      mcp_method: method,
      status,
      outcome: "ok",
    });
  });

  it("names the tool id of a tool the config knows", async () => {
    await expect(lineFor(TOOLS_CALL)).resolves.toMatchObject({ tool_id: TOOL.id });
  });

  it("names neither the id nor the name of a tool the config does not know", async () => {
    const line = await lineFor(rpc("tools/call", { name: "unknown-tool-marker" }));

    expect(line).toMatchObject({ mcp_method: "tools/call", outcome: "ok" });
    expect(line["tool_id"] ?? null).toBeNull();
    expect(output.join("")).not.toContain("unknown-tool-marker");
  });

  it("has a null method when the body was refused", async () => {
    const line = await lineFor(rpc("tools/call", { name: 5 }));

    expect(line).toMatchObject({ mcp_method: null, outcome: ErrorCodes.VALIDATION_FAILED });
  });

  it("says method_not_found for an unknown method without naming it", async () => {
    const line = await lineFor(rpc("method-marker/list"));

    expect(line).toMatchObject({ mcp_method: null, status: 200, outcome: "method_not_found" });
    expect(output.join("")).not.toContain("method-marker");
  });

  it("says upstream_error for an upstream JSON-RPC error without its message", async () => {
    callTool.answer = { kind: "error", code: -32602, message: "upstream-message-marker" };

    const line = await lineFor(TOOLS_CALL);

    expect(line).toMatchObject({ status: 200, outcome: "upstream_error", tool_id: TOOL.id });
    expect(output.join("")).not.toContain("upstream-message-marker");
  });

  it.each(DECISIONS)("has the VF code for %s answered with 200", async (_name, make) => {
    const error = make();
    callTool.error = error;

    const line = await lineFor(TOOLS_CALL);

    expect(line).toMatchObject({ status: 200, outcome: error.code, tool_id: TOOL.id });
  });

  it.each([
    ["an unreachable upstream", EdgeGatewayErrors.upstreamUnreachable(new Error(CAUSE)), false],
    ["a refused answer", EdgeGatewayErrors.upstreamInvalidResponse(new Error(CAUSE)), false],
    ["a stream that failed", EdgeGatewayErrors.upstreamCallUnfinished(new Error(CAUSE)), true],
  ])("logs the reason of %s", async (_name, error, streams) => {
    callTool.streams = streams;
    callTool.error = error;

    const line = await lineFor(TOOLS_CALL);

    expect(line).toMatchObject({ outcome: error.code, reason: CAUSE });
  });

  it.each([
    ["tools/call", TOOLS_CALL, () => callTool, false, "unknown"],
    ["tools/call in a stream", TOOLS_CALL, () => callTool, true, "unknown"],
    ["tools/list", TOOLS_LIST, () => listTools, false, "client_disconnected"],
    ["initialize", INITIALIZE, () => openMcpSession, false, "client_disconnected"],
  ])("logs a disconnect during %s", async (_name, payload, fake, streams, outcome) => {
    callTool.streams = streams;
    const held = fake();
    releases.push(held.gate.hold());
    const called = held.gate.nextCall();
    const { socket, answered } = await sendOverSocket(payload);
    await Promise.race([called, answered]);
    expect(held.inputs).toHaveLength(1);

    socket.destroy();

    await vi.waitFor(() => {
      expect(completedLines()).toHaveLength(1);
    });
    expect(completedLines()[0]).toMatchObject({ outcome });
  });

  it("no log line holds arguments, results, progress, tokens, labels or header values", async () => {
    const headers = {
      "mcp-session-id": "sent-token-marker",
      "x-vetoflux-session": "label-marker",
      "x-custom": "header-marker",
      "user-agent": "agent-header-marker",
    };
    const call = rpc("tools/call", {
      name: "unknown-tool-marker",
      arguments: { note: "argument-marker" },
      _meta: { progressToken: "progress-token-marker" },
    });
    const payloads = [
      INITIALIZE,
      rpc("tools/list", { cursor: "cursor-marker" }),
      call,
      rpc("method-marker"),
      notification("notifications/notification-marker"),
      CANCELLED,
    ];
    listTools.result = { tools: [{ name: "listed-marker" }], nextCursor: "next-cursor-marker" };
    callTool.answer = { kind: "result", result: { text: "result-marker" } };
    callTool.progress = [{ progress: 987_654_321, total: 987_654_322 }];
    for (const payload of payloads) {
      expect((await post(payload, headers)).statusCode).toBeLessThan(300);
    }
    callTool.streams = true;
    await post(call, headers);
    callTool.answer = { kind: "error", code: -1, message: "upstream-message-marker" };
    await post(call, headers);
    for (const [, make] of DECISIONS) {
      failEveryUseCase(make());
      await post(call, headers);
    }
    failEveryUseCase(new TypeError("thrown-message-marker"));
    await post(call, headers);

    expect(completedLines()).toHaveLength(payloads.length + 2 + DECISIONS.length + 1);
    const all = output.join("");
    for (const secret of [KEY, "Bearer", "-marker", "987654321", "987654322"]) {
      // The cause of an upstream failure is the one marker that belongs in the log.
      expect(all.replaceAll(CAUSE, "")).not.toContain(secret);
    }
  });
});
