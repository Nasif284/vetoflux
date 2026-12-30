import { connect, type Socket } from "node:net";
import { setImmediate as nextTurn, setTimeout as wait } from "node:timers/promises";
import { ErrorCodes, type ErrorCode, type IVetofluxErrorJSON } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_ID,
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
import { CheckStatuses } from "../../domain/enums/check-status.enum.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { createHttpServer, type IHttpServerDeps, type IReceiveLimits } from "./http-server.ts";
import { RequestDrain } from "./request-drain.ts";

const FOUR_MIB = 4 * 1024 * 1024;
const SOCKET_WAIT_MS = 2000;
// Built at run time, so no literal here looks like a real key to a secret scanner.
const KEY = `vf_live_${"Zq7-_".repeat(9).slice(0, 43)}`;
const BODY = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
const CALL = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name: "echo" },
});
const SECRET_MESSAGE = "unexpected-message-marker";

let authorizeAgent: FakeAuthorizeAgent;
let checkReadiness: FakeCheckReadiness;
let drain: RequestDrain;
let requestLimits: FakeRequestLimits;
let answerBytes: FakeAnswerBytes;
let callTool: FakeCallTool;
let deps: () => IHttpServerDeps;
let app: FastifyInstance;
let output: string[];
let sockets: Socket[];
let releases: (() => void)[];

beforeEach(() => {
  authorizeAgent = new FakeAuthorizeAgent();
  checkReadiness = new FakeCheckReadiness();
  drain = new RequestDrain();
  requestLimits = new FakeRequestLimits();
  answerBytes = new FakeAnswerBytes();
  callTool = new FakeCallTool();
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
  deps = () => ({
    authorizeAgent,
    checkReadiness,
    openMcpSession: new FakeOpenMcpSession(),
    checkMcpSession: new FakeCheckMcpSession(),
    listTools: new FakeListTools(),
    callTool,
    cancelCall: new FakeCancelCall(),
    drain,
    requestLimits,
    answerBytes,
    logger,
  });
  app = createHttpServer(deps());
});

afterEach(async () => {
  releases.forEach((release) => {
    release();
  });
  sockets.forEach((socket) => socket.destroy());
  await app.close();
});

function mcpPost(overrides: Partial<InjectOptions> = {}): InjectOptions {
  return {
    method: "POST",
    url: "/mcp/github",
    headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
    payload: BODY,
    ...overrides,
  };
}

async function send(options: InjectOptions): Promise<LightMyRequestResponse> {
  return app.inject(options);
}

function errorOf(response: LightMyRequestResponse): IVetofluxErrorJSON {
  return response.json<{ error: IVetofluxErrorJSON }>().error;
}

function expectError(response: LightMyRequestResponse, status: number, code: ErrorCode): void {
  expect(response.statusCode).toBe(status);
  expect(errorOf(response)).toMatchObject({ code, rule_id: null });
  expect(errorOf(response).request_id).toBe(response.headers["x-request-id"]);
}

function expectPong(response: LightMyRequestResponse): void {
  expect(response.statusCode).toBe(200);
  expect(response.json()).toStrictEqual({ jsonrpc: "2.0", id: 1, result: {} });
}

function completedLines(): Record<string, unknown>[] {
  return output
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line["msg"] === "request completed");
}

async function isSettled(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  void promise.then(() => {
    settled = true;
  });
  await nextTurn();
  return settled;
}

/** Sends the headers only, so the body stays owed. */
async function sendHeadersOnly(headers: readonly string[]): Promise<Socket> {
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the server has no TCP port");
  }
  const socket = connect(address.port, "127.0.0.1");
  sockets.push(socket);
  const head = ["POST /mcp/github HTTP/1.1", "Host: localhost", ...headers, "", ""];
  socket.write(head.join("\r\n"));
  return socket;
}

function firstAnswer(socket: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("no answer while the body was still owed"));
    }, SOCKET_WAIT_MS);
    socket.once("data", (chunk) => {
      clearTimeout(timer);
      resolve(chunk.toString("utf8"));
    });
  });
}

describe("the time to receive a request", () => {
  function serverWith(receiveLimits?: IReceiveLimits): FastifyInstance {
    return createHttpServer({ ...deps(), ...(receiveLimits && { receiveLimits }) });
  }

  it("is 10 seconds for the headers and 30 in all", () => {
    const { server } = serverWith();

    // Node swaps the two when the first is larger, which would double the time for a body.
    expect(server).toMatchObject({ headersTimeout: 10_000, requestTimeout: 30_000 });
  });

  it("cuts off a body that comes too slowly", async () => {
    await app.close();
    app = serverWith({ headersMs: 200, requestMs: 400, checkEveryMs: 50 });
    const startedAt = Date.now();
    const socket = await sendHeadersOnly([
      `Authorization: Bearer ${KEY}`,
      "Content-Type: application/json",
      "Content-Length: 1000",
    ]);

    await new Promise((resolve) => socket.resume().once("close", resolve));

    expect(Date.now() - startedAt).toBeLessThan(1_500);
  });
});

describe("what an agent may hold open", () => {
  const AUTH = `Authorization: Bearer ${KEY}`;
  const JSON_TYPE = "Content-Type: application/json";
  const NOTHING_HELD = { openRequests: 0, heldBytes: 0 };

  it("answers 503 before the body when no more requests may be open", async () => {
    requestLimits.refusesRequests = true;

    const socket = await sendHeadersOnly([AUTH, JSON_TYPE, "Content-Length: 1000"]);

    expect(await firstAnswer(socket)).toContain("503 Service Unavailable");
    await vi.waitFor(() => {
      expect(requestLimits).toMatchObject(NOTHING_HELD);
    });
  });

  it("answers 503 and closes the connection when a body does not fit any more", async () => {
    requestLimits.refusesBodies = true;
    const socket = await sendHeadersOnly([AUTH, JSON_TYPE, "Content-Length: 1000"]);
    const closed = new Promise((resolve) => socket.once("close", resolve));

    socket.write("{");

    expect(await firstAnswer(socket)).toContain("503 Service Unavailable");
    await closed;
    expect(requestLimits).toMatchObject(NOTHING_HELD);
  });

  it.each([
    ["with an unknown length", "Transfer-Encoding: chunked"],
    ["without a body", "Accept: application/json"],
  ])("answers 411 to a request %s, before the access check", async (_name, header) => {
    const socket = await sendHeadersOnly([AUTH, JSON_TYPE, header]);
    const closed = new Promise((resolve) => socket.once("close", resolve));

    expect(await firstAnswer(socket)).toMatch(/411 Length Required[^]*VF_LENGTH_REQUIRED/);
    await closed;
    expect(authorizeAgent.inputs).toEqual([]);
    expect(completedLines()).toMatchObject([{ outcome: "VF_LENGTH_REQUIRED" }]);
  });

  it("counts nothing for a caller without a valid key", async () => {
    authorizeAgent.error = EdgeGatewayErrors.agentKeyInvalid();

    await send(mcpPost());

    expect(requestLimits.openedFor).toEqual([]);
    expect(requestLimits.bodies).toEqual([]);
  });

  it("stops reading a body in one-byte pieces once it is refused", async () => {
    const bytesRead = new Promise<number>((resolve) => {
      app.server.once("connection", (server: Socket) => {
        server.once("close", () => {
          resolve(server.bytesRead);
        });
      });
    });
    const socket = await sendHeadersOnly([AUTH, JSON_TYPE, "Transfer-Encoding: chunked"]);
    socket.on("error", () => undefined);

    socket.write("1\r\n \r\n".repeat(700_000));

    expect(await bytesRead).toBeLessThan(1024 * 1024);
  });

  it("counts body bytes only once they arrive, until the client leaves halfway", async () => {
    const socket = await sendHeadersOnly([AUTH, JSON_TYPE, `Content-Length: ${String(FOUR_MIB)}`]);
    await vi.waitFor(() => {
      expect(requestLimits.openedFor).toEqual([{ workspaceId: WORKSPACE_ID, agentId: AGENT_ID }]);
    });
    expect(requestLimits).toMatchObject({ openRequests: 1, heldBytes: 0 });

    socket.write(" ".repeat(1_000_000));

    await vi.waitFor(() => {
      expect(requestLimits.heldBytes).toBeGreaterThanOrEqual(1_000_000);
    });
    expect(requestLimits.heldBytes).toBeLessThan(2_100_000);

    socket.destroy();

    await vi.waitFor(() => {
      expect(requestLimits).toMatchObject(NOTHING_HELD);
    });
  });

  it("holds the body bytes and the request until it is answered", async () => {
    const release = callTool.gate.hold();
    releases.push(release);
    const called = callTool.gate.nextCall();
    const payload = CALL;

    const answer = send(mcpPost({ payload }));
    await called;

    expect(requestLimits.bodies).toEqual([payload.length]);
    expect(requestLimits).toMatchObject({ openRequests: 1, heldBytes: payload.length });
    release();
    await answer;
    expect(requestLimits).toMatchObject(NOTHING_HELD);
  });
});

describe("a client that leaves early", () => {
  const AUTH = `Authorization: Bearer ${KEY}`;
  const JSON_TYPE = "Content-Type: application/json";
  const NOTHING_HELD = { openRequests: 0, heldBytes: 0 };

  function requestText(body: string, declaredBytes = body.length): string {
    const length = `Content-Length: ${String(declaredBytes)}`;
    const head = ["POST /mcp/github HTTP/1.1", "Host: localhost", AUTH, JSON_TYPE, length];
    return [...head, "", body].join("\r\n");
  }

  async function leave(socket: Socket): Promise<void> {
    const closed = new Promise((resolve) => {
      app.server.once("connection-closed", resolve);
    });
    socket.destroy();
    await closed;
  }

  beforeEach(() => {
    app.server.on("connection", (socket: Socket) => {
      socket.once("close", () => app.server.emit("connection-closed"));
    });
  });

  it("holds nothing after leaving during the access check", async () => {
    const release = authorizeAgent.hold();
    releases.push(release);
    const checked = authorizeAgent.nextCall();
    const socket = await sendHeadersOnly([AUTH, JSON_TYPE, "Content-Length: 1000"]);
    await checked;

    await leave(socket);
    release();

    await vi.waitFor(() => {
      expect(requestLimits.openedFor).toHaveLength(1);
    });
    expect(requestLimits).toMatchObject(NOTHING_HELD);
    await drain.whenIdle();
    expect(completedLines()).toMatchObject([{ outcome: "client_disconnected" }]);
  });

  it("passes an aborted signal on after leaving during the second access check", async () => {
    const first = authorizeAgent.nextCall();
    const socket = await sendHeadersOnly([
      AUTH,
      JSON_TYPE,
      `Content-Length: ${String(CALL.length)}`,
    ]);
    await first;
    await nextTurn();
    const release = authorizeAgent.hold();
    releases.push(release);
    const second = authorizeAgent.nextCall();
    socket.write(CALL);
    await second;

    await leave(socket);
    release();

    await vi.waitFor(() => {
      expect(callTool.inputs).toHaveLength(1);
    });
    expect(callTool.inputs[0]?.signal.aborted).toBe(true);
    expect(requestLimits).toMatchObject(NOTHING_HELD);
  });

  it("ends every pipelined request when the connection closes", async () => {
    const warnings: Error[] = [];
    const warned = (warning: Error): void => {
      warnings.push(warning);
    };
    process.on("warning", warned);
    releases.push(callTool.gate.hold());
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as { port: number };
    const socket = connect(port, "127.0.0.1");
    sockets.push(socket);
    socket.write(requestText(CALL).repeat(12) + requestText("{", 1000));
    await vi.waitFor(() => {
      expect(callTool.inputs).toHaveLength(12);
      expect(requestLimits.openRequests).toBe(13);
    });

    await leave(socket);

    await vi.waitFor(() => {
      expect(requestLimits).toMatchObject(NOTHING_HELD);
    });
    await drain.whenIdle();
    expect(callTool.inputs.map(({ signal }) => signal.aborted)).toEqual(Array(12).fill(true));
    const outcomes = completedLines().map(({ outcome }) => outcome);
    expect(outcomes).toEqual([...Array<string>(12).fill("unknown"), "client_disconnected"]);
    process.off("warning", warned);
    expect(warnings).toEqual([]);
  });

  it("ends an answered request once, although its connection closes later", async () => {
    const socket = await sendHeadersOnly([
      AUTH,
      JSON_TYPE,
      `Content-Length: ${String(BODY.length)}`,
    ]);
    socket.write(BODY);
    await firstAnswer(socket);

    await leave(socket);

    await drain.whenIdle();
    expect(completedLines()).toMatchObject([{ outcome: "ok" }]);
    expect(requestLimits).toMatchObject(NOTHING_HELD);
  });
});

describe("the time a client has to take its answer", () => {
  const LIMIT_MS = 400;
  const ANSWER_BYTES = 32 * 1024 * 1024;
  const HEADERS = [`Authorization: Bearer ${KEY}`, "Content-Type: application/json"];

  beforeEach(() => {
    callTool.answer = { kind: "result", result: { text: "x".repeat(ANSWER_BYTES) } };
    app = createHttpServer({ ...deps(), sendLimits: { baseMs: LIMIT_MS, bytesPerMs: Infinity } });
  });

  async function sendCall(): Promise<Socket> {
    const socket = await sendHeadersOnly([...HEADERS, `Content-Length: ${String(CALL.length)}`]);
    socket.on("error", () => undefined);
    socket.write(CALL);
    return socket;
  }

  async function expectCutOff(...linesBefore: object[]): Promise<void> {
    await vi.waitFor(
      () => {
        expect(completedLines()).toMatchObject([...linesBefore, { outcome: "unknown" }]);
      },
      { timeout: 4_000 },
    );
    expect(requestLimits.openRequests).toBe(0);
    expect(answerBytes.waiting).toBe(0);
  }

  it.each([false, true])("closes a client that never reads (event stream: %s)", async (streams) => {
    callTool.streams = streams;

    await sendCall();

    await vi.waitFor(() => {
      expect(answerBytes.waiting).toBeGreaterThanOrEqual(ANSWER_BYTES);
    });
    await expectCutOff();
  });

  it("closes a client that reads a little all the time", async () => {
    const socket = await sendCall();
    socket.on("data", () => {
      socket.pause();
      setTimeout(() => socket.resume(), LIMIT_MS / 8);
    });

    await expectCutOff();
  });

  it("closes a client that sends stray bytes instead of reading", async () => {
    const socket = await sendCall();
    const timer = setInterval(() => socket.write("\r\n"), LIMIT_MS / 8);
    releases.push(() => {
      clearInterval(timer);
    });

    await expectCutOff();
  });

  it("closes the connection when the unread answer is of a second, pipelined request", async () => {
    const socket = await sendHeadersOnly([...HEADERS, `Content-Length: ${String(BODY.length)}`]);
    socket.on("error", () => undefined);

    socket.write(BODY + pipelined(CALL));

    await expectCutOff({ outcome: "ok" });
  });

  it("does not count the time an answer waits behind an earlier one", async () => {
    callTool.answer = { kind: "result", result: { text: "first" } };
    const release = callTool.gate.hold();
    releases.push(release);
    const socket = await sendHeadersOnly([...HEADERS, `Content-Length: ${String(CALL.length)}`]);
    let received = "";
    socket.on("data", (chunk) => {
      received += String(chunk);
    });
    socket.write(CALL + pipelined(BODY));

    await wait(LIMIT_MS * 2.5);
    release();

    await vi.waitFor(() => {
      expect(received.match(/200 OK/g)).toHaveLength(2);
    });
  });

  it("gives a large answer more time", async () => {
    const sendLimits = { baseMs: LIMIT_MS, bytesPerMs: ANSWER_BYTES / 3_000 };
    app = createHttpServer({ ...deps(), sendLimits });
    const socket = await sendCall();
    let received = 0;
    let sincePause = 0;
    socket.on("data", (chunk) => {
      received += chunk.length;
      sincePause += chunk.length;
      if (sincePause > ANSWER_BYTES / 8) {
        sincePause = 0;
        socket.pause();
        setTimeout(() => socket.resume(), LIMIT_MS / 4);
      }
    });

    await vi.waitFor(
      () => {
        expect(received).toBeGreaterThan(ANSWER_BYTES);
      },
      { timeout: 4_000 },
    );
  });

  it("waits longer than the limit for an upstream that has not answered yet", async () => {
    const release = callTool.gate.hold();
    releases.push(release);
    const socket = await sendCall();

    await wait(LIMIT_MS * 2.5);
    release();

    expect(await firstAnswer(socket)).toContain("200 OK");
  });

  function pipelined(body: string): string {
    const lines = ["POST /mcp/github HTTP/1.1", "Host: localhost", ...HEADERS];
    return [...lines, `Content-Length: ${String(body.length)}`, "", body].join("\r\n");
  }
});

describe("POST /mcp/:upstream access check", () => {
  it.each([
    ["no Authorization header", undefined],
    ["another scheme", `Basic ${KEY}`],
    ["the scheme alone", "Bearer"],
    ["two values", `Bearer ${KEY} ${KEY}`],
  ])("passes no key for %s", async (_name, authorization) => {
    authorizeAgent.error = EdgeGatewayErrors.agentKeyInvalid();
    const headers = authorization === undefined ? {} : { authorization };

    const response = await send(mcpPost({ headers }));

    expect(authorizeAgent.inputs).toEqual([{ presentedKey: null, upstreamName: "github" }]);
    expectError(response, 401, ErrorCodes.KEY_INVALID);
  });

  it.each(["Bearer", "bearer", "BEARER", "bEaReR"])(
    "passes the exact key for the scheme %s",
    async (scheme) => {
      await send(mcpPost({ headers: { authorization: `${scheme} ${KEY}` } }));

      expect(authorizeAgent.inputs).toEqual([{ presentedKey: KEY, upstreamName: "github" }]);
    },
  );

  it("passes the decoded upstream name", async () => {
    await send(mcpPost({ url: "/mcp/git%68ub" }));

    const input = { presentedKey: KEY, upstreamName: "github" };
    expect(authorizeAgent.inputs).toEqual([input, input]);
  });

  it.each([
    ["KEY_INVALID", EdgeGatewayErrors.agentKeyInvalid(), 401, ErrorCodes.KEY_INVALID],
    [
      "UPSTREAM_NOT_GRANTED",
      EdgeGatewayErrors.upstreamNotGranted(),
      403,
      ErrorCodes.UPSTREAM_NOT_GRANTED,
    ],
    [
      "GATEWAY_UNAVAILABLE",
      EdgeGatewayErrors.gatewayUnavailable(new Error(SECRET_MESSAGE)),
      503,
      ErrorCodes.GATEWAY_UNAVAILABLE,
    ],
    ["an unexpected error", new TypeError(SECRET_MESSAGE), 503, ErrorCodes.GATEWAY_UNAVAILABLE],
  ])("answers %s with its error body", async (_name, error, status, code) => {
    authorizeAgent.error = error;

    const response = await send(mcpPost());

    expectError(response, status, code);
    expect(response.body).not.toContain(SECRET_MESSAGE);
  });

  it("answers the ping of an authorized agent, checked before and after the body", async () => {
    const response = await send(mcpPost());

    expectPong(response);
    expect(authorizeAgent.inputs).toHaveLength(2);
  });

  it("refuses a request whose key was revoked while its body was on the way", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
    const called = authorizeAgent.nextCall();
    const socket = await sendHeadersOnly([
      `Authorization: Bearer ${KEY}`,
      "Content-Type: application/json",
      `Content-Length: ${String(body.length)}`,
    ]);
    await called;
    await nextTurn();
    authorizeAgent.error = EdgeGatewayErrors.agentKeyInvalid();

    socket.write(body);

    await expect(firstAnswer(socket)).resolves.toContain("401");
    expect(authorizeAgent.inputs).toHaveLength(2);
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["a body over 4 MiB", "x".repeat(FOUR_MIB + 1)],
  ])("checks access before reading the body: %s gets 401", async (_name, payload) => {
    authorizeAgent.error = EdgeGatewayErrors.agentKeyInvalid();

    const response = await send(mcpPost({ payload }));

    expectError(response, 401, ErrorCodes.KEY_INVALID);
  });

  it("checks access before reading the body: answers while no body byte is sent", async () => {
    authorizeAgent.error = EdgeGatewayErrors.agentKeyInvalid();
    const socket = await sendHeadersOnly([
      `Authorization: Bearer ${KEY}`,
      "Content-Type: application/json",
      "Content-Length: 1000",
    ]);

    await expect(firstAnswer(socket)).resolves.toMatch(/^HTTP\/1\.1 401 /);
  });
});

describe("POST /mcp/:upstream body of an authorized agent", () => {
  it("answers 413 over 4 MiB", async () => {
    const response = await send(mcpPost({ payload: "x".repeat(FOUR_MIB + 1) }));

    expectError(response, 413, ErrorCodes.PAYLOAD_TOO_LARGE);
  });

  it("accepts a body of exactly 4 MiB", async () => {
    const bodyWith = (pad: string): string =>
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "search_issues", arguments: { pad } },
      });
    const payload = bodyWith("x".repeat(FOUR_MIB - bodyWith("").length));

    const response = await send(mcpPost({ payload }));

    expect(Buffer.byteLength(payload)).toBe(FOUR_MIB);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ jsonrpc: "2.0", id: 1, result: { content: [] } });
  });

  it.each([
    ["invalid JSON", "application/json", "{not json"],
    ["text/plain", "text/plain", BODY],
  ])("answers 400 for %s", async (_name, contentType, payload) => {
    const headers = { authorization: `Bearer ${KEY}`, "content-type": contentType };

    const response = await send(mcpPost({ headers, payload }));

    expectError(response, 400, ErrorCodes.VALIDATION_FAILED);
  });
});

describe("Origin and methods", () => {
  it.each(["https://app.example.test", "http://localhost:3000", "null"])(
    "refuses a request with an Origin header: %s",
    async (origin) => {
      const headers = { authorization: `Bearer ${KEY}`, origin };

      const response = await send(mcpPost({ headers }));

      expectError(response, 403, ErrorCodes.FORBIDDEN);
      expect(authorizeAgent.inputs).toEqual([]);
    },
  );

  it.each(["GET", "DELETE"] as const)("answers 405 for GET and DELETE: %s", async (method) => {
    const response = await send({
      method,
      url: "/mcp/github",
      headers: { authorization: `Bearer ${KEY}` },
    });

    expect(response.statusCode).toBe(405);
    expect(response.headers["allow"]).toBe("POST");
    expect(response.body).toBe("");
    expect(response.headers["x-request-id"]).toEqual(expect.any(String));
    expect(authorizeAgent.inputs).toEqual([]);
  });
});

describe("requests that match no route", () => {
  it.each(["/path-marker", "/mcp", "/mcp/github/path-marker"])(
    "answers 404 without echoing %s",
    async (url) => {
      const response = await send(mcpPost({ url }));

      expectError(response, 404, ErrorCodes.NOT_FOUND);
      expect(response.body).not.toContain("path-marker");
      expect(response.body).not.toContain(url);
    },
  );

  it.each([
    ["bad percent-encoding", "/mcp/%zz-path-marker", "path-marker"],
    ["a name over 100 characters", `/mcp/${"q".repeat(101)}`, "qqqqqqqqqq"],
  ])("answers 400 for %s without echoing the path", async (_name, url, marker) => {
    const response = await send(mcpPost({ url }));

    expectError(response, 400, ErrorCodes.VALIDATION_FAILED);
    expect(response.body).not.toContain(marker);
    expect(authorizeAgent.inputs).toEqual([]);
  });

  it("makes its own request id and ignores the client's", async () => {
    const sent = "client-chosen-id";
    const headers = { "x-request-id": sent, "request-id": sent };

    const first = await send({ method: "GET", url: "/path-marker", headers });
    const second = await send({ method: "GET", url: "/path-marker", headers });

    expectError(first, 404, ErrorCodes.NOT_FOUND);
    expect(first.headers["x-request-id"]).not.toBe(sent);
    expect(second.headers["x-request-id"]).not.toBe(first.headers["x-request-id"]);
  });
});

describe("health routes", () => {
  it("healthz answers 200 ok without a key", async () => {
    const response = await send({ method: "GET", url: "/healthz" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ status: "ok" });
    expect(response.headers["x-request-id"]).toEqual(expect.any(String));
    expect(authorizeAgent.inputs).toEqual([]);
  });

  it("healthz is 503 while draining", async () => {
    drain.begin();

    const response = await send({ method: "GET", url: "/healthz" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toStrictEqual({ status: "draining" });
  });

  it("readyz answers 200 with each check without a key", async () => {
    const response = await send({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({
      status: "ready",
      checks: { redis: "ok", subscription: "ok" },
    });
    expect(authorizeAgent.inputs).toEqual([]);
  });

  it.each([
    ["Redis", CheckStatuses.FAILED, CheckStatuses.OK],
    ["the subscription", CheckStatuses.OK, CheckStatuses.FAILED],
  ])("readyz is 503 without Redis or the subscription: %s", async (_name, redis, subscription) => {
    checkReadiness.result = { ready: false, checks: { redis, subscription } };

    const response = await send({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toStrictEqual({
      status: "not_ready",
      checks: { redis, subscription },
    });
  });

  it("readyz is 503 while draining, even with every check passing", async () => {
    drain.begin();

    const response = await send({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ status: "not_ready" });
  });

  it("readyz is 503 when the check itself throws", async () => {
    checkReadiness.error = new Error(SECRET_MESSAGE);

    const response = await send({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain(SECRET_MESSAGE);
  });
});

describe("draining", () => {
  it("refuses a new MCP request without checking access", async () => {
    drain.begin();

    const response = await send(mcpPost());

    expectError(response, 503, ErrorCodes.GATEWAY_UNAVAILABLE);
    expect(authorizeAgent.inputs).toEqual([]);
  });

  it("lets an open request finish and is idle only after it", async () => {
    const release = authorizeAgent.hold();
    releases.push(release);
    const called = authorizeAgent.nextCall();
    const pending = send(mcpPost());
    await Promise.race([called, pending]);
    drain.begin();
    const idle = drain.whenIdle();

    await expect(isSettled(idle)).resolves.toBe(false);
    release();
    const response = await pending;

    expectPong(response);
    await expect(isSettled(idle)).resolves.toBe(true);
  });

  it("is idle once the client of an open request disconnects", async () => {
    const called = authorizeAgent.nextCall();
    const socket = await sendHeadersOnly([
      `Authorization: Bearer ${KEY}`,
      "Content-Type: application/json",
      "Content-Length: 1000",
    ]);
    // A missing route answers at once, so waiting for the answer too keeps a failure short.
    await Promise.race([called, firstAnswer(socket)]);
    await nextTurn();
    drain.begin();
    const idle = drain.whenIdle();
    await expect(isSettled(idle)).resolves.toBe(false);

    socket.destroy();

    await idle;
  });

  it("never counts a health request as open", async () => {
    releases.push(checkReadiness.hold());
    const called = checkReadiness.nextCall();
    const pending = send({ method: "GET", url: "/readyz" });
    await Promise.race([called, pending]);

    await expect(isSettled(drain.whenIdle())).resolves.toBe(true);
  });
});

describe("request logging", () => {
  const AUTHORIZED = { workspace_id: WORKSPACE_ID, agent_id: AGENT_ID, upstream_id: UPSTREAM_ID };

  interface ILogCase {
    readonly name: string;
    readonly request: InjectOptions;
    readonly error?: Error;
    readonly draining?: boolean;
    readonly line: Record<string, unknown>;
  }

  const mcpLine = { method: "POST", route: "/mcp/:upstream" };
  const unavailable = { status: 503, outcome: ErrorCodes.GATEWAY_UNAVAILABLE };
  const invalid = { status: 400, outcome: ErrorCodes.VALIDATION_FAILED };

  const cases: readonly ILogCase[] = [
    {
      name: "liveness",
      request: { method: "GET", url: "/healthz" },
      line: { method: "GET", route: "/healthz", status: 200, outcome: "ok" },
    },
    {
      name: "readiness",
      request: { method: "GET", url: "/readyz" },
      line: { method: "GET", route: "/readyz", status: 200, outcome: "ok" },
    },
    {
      name: "an authorized agent",
      request: mcpPost(),
      line: { ...mcpLine, status: 200, outcome: "ok", mcp_method: "ping", ...AUTHORIZED },
    },
    {
      name: "a bad key",
      request: mcpPost(),
      error: EdgeGatewayErrors.agentKeyInvalid(),
      line: { ...mcpLine, status: 401, outcome: ErrorCodes.KEY_INVALID },
    },
    {
      name: "no grant",
      request: mcpPost(),
      error: EdgeGatewayErrors.upstreamNotGranted(),
      line: { ...mcpLine, status: 403, outcome: ErrorCodes.UPSTREAM_NOT_GRANTED },
    },
    {
      name: "an unavailable gateway",
      request: mcpPost(),
      error: EdgeGatewayErrors.gatewayUnavailable(
        new Error("outer reason", { cause: new Error("innermost reason") }),
      ),
      line: { ...mcpLine, ...unavailable, reason: "innermost reason" },
    },
    {
      name: "an unexpected error",
      request: mcpPost(),
      error: new TypeError(SECRET_MESSAGE),
      line: { ...mcpLine, ...unavailable, reason: "unexpected TypeError" },
    },
    {
      name: "an Origin header",
      request: mcpPost({ headers: { origin: "https://header-marker.example.test" } }),
      line: { ...mcpLine, status: 403, outcome: ErrorCodes.FORBIDDEN },
    },
    {
      name: "invalid JSON",
      request: mcpPost({ payload: "{body-marker" }),
      line: { ...mcpLine, ...invalid, mcp_method: null, ...AUTHORIZED },
    },
    {
      name: "a body over the limit",
      request: mcpPost({ payload: "body-marker".repeat(FOUR_MIB / 10) }),
      line: {
        ...mcpLine,
        status: 413,
        outcome: ErrorCodes.PAYLOAD_TOO_LARGE,
        mcp_method: null,
        ...AUTHORIZED,
      },
    },
    {
      name: "a draining gateway",
      request: mcpPost(),
      draining: true,
      line: { ...mcpLine, ...unavailable, reason: expect.any(String) },
    },
    {
      name: "a method that is not allowed",
      request: { method: "GET", url: "/mcp/path-marker?q=query-marker" },
      line: {
        method: "GET",
        route: "/mcp/:upstream",
        status: 405,
        outcome: "method_not_allowed",
      },
    },
    {
      name: "an unknown route",
      request: { method: "GET", url: "/path-marker?q=query-marker" },
      line: { method: "GET", route: null, status: 404, outcome: ErrorCodes.NOT_FOUND },
    },
    {
      name: "a bad URL",
      request: mcpPost({ url: "/mcp/%zz-path-marker?q=query-marker" }),
      line: { method: "POST", route: null, ...invalid },
    },
    {
      name: "a very long name",
      request: mcpPost({ url: `/mcp/${"path-marker".repeat(10)}` }),
      line: { method: "POST", ...invalid },
    },
  ];

  async function run({ request, error, draining }: ILogCase): Promise<LightMyRequestResponse> {
    authorizeAgent.error = error ?? null;
    if (draining === true) {
      drain.begin();
    }
    return send(request);
  }

  it.each(cases)("writes exactly one line for $name", async (logCase) => {
    const response = await run(logCase);

    expect(completedLines()).toHaveLength(1);
    expect(completedLines()[0]).toMatchObject({
      ...logCase.line,
      request_id: response.headers["x-request-id"],
      duration_ms: expect.any(Number) as number,
    });
  });

  it("logs how long the request took", async () => {
    const release = authorizeAgent.hold();
    releases.push(release);
    const called = authorizeAgent.nextCall();
    const pending = send(mcpPost());
    await Promise.race([called, pending]);
    await wait(30);
    release();
    await pending;

    expect(completedLines()[0]?.["duration_ms"]).toBeGreaterThanOrEqual(25);
  });

  it("no log line holds the key, headers, body or raw path", async () => {
    const marked: InjectOptions = mcpPost({
      url: "/mcp/path-marker?q=query-marker",
      headers: {
        authorization: `Bearer ${KEY}`,
        "content-type": "application/json",
        "x-custom-auth": "header-marker",
        cookie: "session=cookie-marker",
      },
      payload: JSON.stringify({ params: { arguments: { note: "body-marker" } } }),
    });
    await send(marked);
    // A drain does not end, so the draining case runs last.
    const drainingLast = [...cases].sort(
      (a, b) => Number(a.draining === true) - Number(b.draining === true),
    );
    for (const logCase of drainingLast) {
      await run(logCase);
    }

    expect(completedLines()).toHaveLength(cases.length + 1);
    const all = output.join("");
    for (const secret of [
      KEY,
      "Bearer",
      "path-marker",
      "query-marker",
      "body-marker",
      "header-marker",
      "cookie-marker",
      SECRET_MESSAGE,
    ]) {
      expect(all).not.toContain(secret);
    }
  });
});
