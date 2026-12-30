import { ErrorCodes, type ErrorCode } from "@vetoflux/errors";
import { isPublicAddress, type AddressPolicy, type ResolveHost } from "@vetoflux/mcp-transport";
import {
  createTestCertificate,
  FakeCallBehaviours,
  FakeMcpBehaviours,
  FakeMcpServer,
  type FakeCallBehaviour,
  type FakeMcpAnswerMode,
  type IFakeMcpServerOptions,
  type ITestCertificate,
} from "@vetoflux/testkit/mcp";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { IMcpSession } from "../../../../src/application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  ICallProgress,
  IUpstreamCall,
  IUpstreamConnection,
} from "../../../../src/application/ports/services/upstream-mcp.port.ts";
import { ProtocolVersions } from "../../../../src/domain/enums/protocol-version.enum.ts";
import { UpstreamKinds } from "../../../../src/domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../../../src/domain/enums/upstream-transport.enum.ts";
import { UpstreamCredential } from "../../../../src/domain/value-objects/upstream-credential.value-object.ts";
import {
  HttpUpstreamMcp,
  type IUpstreamMcpLimits,
} from "../../../../src/infrastructure/services/mcp/http-upstream-mcp.ts";
import { anUpstream } from "../../../builders/workspace-config.builder.ts";

const TOKEN = "made-up-token-for-tests-0001";
const LIMITS: IUpstreamMcpLimits = {
  connectMs: 2000,
  shortRequestMs: 3000,
  callSilenceMs: 2000,
  callMs: 4000,
  maxMessageBytes: 4 * 1024 * 1024,
  maxResponseBytes: 16 * 1024 * 1024,
  maxServerRequests: 20,
};
const SESSION: IMcpSession = {
  upstreamSessionId: "session-1",
  protocolVersion: ProtocolVersions.V2025_06_18,
  idKey: new Uint8Array(32).fill(1),
};
const CALL: IUpstreamCall = {
  requestId: "agent-7",
  name: "echo",
  arguments: { text: "hello" },
  progressToken: "p-1",
};
const UPSTREAM_ID = expect.stringMatching(/^vf-[\w-]{43}$/) as unknown;
const ANSWER_MODES: FakeMcpAnswerMode[] = ["json", "event_stream"];

let certificate: ITestCertificate;
let originalCertificates: string[];
const servers: FakeMcpServer[] = [];
const connections: IUpstreamConnection[] = [];

beforeAll(() => {
  certificate = createTestCertificate(["mcp.test"]);
  originalCertificates = getCACertificates("default");
  // Security: the adapter has no CA option, so the test trusts its certificate process-wide.
  setDefaultCACertificates([...originalCertificates, certificate.cert]);
});

afterAll(() => {
  setDefaultCACertificates(originalCertificates);
});

afterEach(async () => {
  for (const connection of connections.splice(0)) connection.close();
  for (const server of servers.splice(0)) await server.close();
});

const resolveToLoopback: ResolveHost = (_hostname, _options, callback) => {
  process.nextTick(callback, null, [{ address: "127.0.0.1", family: 4 }]);
};

interface IScenario {
  server?: Partial<IFakeMcpServerOptions>;
  limits?: Partial<IUpstreamMcpLimits>;
  credential?: UpstreamCredential | null;
  isAllowedAddress?: AddressPolicy;
  takeAnswerBytes?: (bytes: number) => boolean;
  upstream?: Parameters<typeof anUpstream>[0];
}

async function prepare(scenario: IScenario = {}) {
  const server = await FakeMcpServer.start({
    ...certificate,
    transport: "streamable_http",
    ...scenario.server,
  });
  servers.push(server);
  const abort = new AbortController();
  const mcp = new HttpUpstreamMcp({
    resolveHost: resolveToLoopback,
    isAllowedAddress: scenario.isAllowedAddress ?? (() => true),
    limits: { ...LIMITS, ...scenario.limits },
  });
  const connection = mcp.connect({
    upstream: anUpstream({
      baseUrl: `https://mcp.test:${String(server.port)}/mcp`,
      ...scenario.upstream,
    }),
    credential:
      scenario.credential === undefined ? UpstreamCredential.bearer(TOKEN) : scenario.credential,
    signal: abort.signal,
    takeAnswerBytes: scenario.takeAnswerBytes ?? (() => true),
  });
  connections.push(connection);
  return { server, connection, abort };
}

function calling(callBehaviour: FakeCallBehaviour, answerAs: FakeMcpAnswerMode = "json") {
  return prepare({ server: { callBehaviour, answerAs } });
}

class RecordingListener implements ICallListener {
  started = 0;
  readonly progress: ICallProgress[] = [];

  streamStarted(): void {
    this.started += 1;
  }

  progressed(progress: ICallProgress): void {
    this.progress.push(progress);
  }
}

async function expectFailure(work: Promise<unknown>, code: ErrorCode): Promise<void> {
  const error: unknown = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toMatchObject({ code });
  expect(inspect(error, { depth: 10 })).not.toContain(TOKEN);
  expect(inspect(error, { depth: 10 })).not.toContain("made-up upstream error text");
}

function callsSeenBy(server: FakeMcpServer): unknown[] {
  return server.requests.filter(
    ({ body }) => (body as { method?: string } | null)?.method === "tools/call",
  );
}

describe("HttpUpstreamMcp", () => {
  describe("addresses and redirects", () => {
    it.each(["127.0.0.1", "10.0.0.1", "169.254.169.254", "::1", "fe80::1"])(
      "refuses private, loopback, link-local and metadata addresses (%s)",
      async (address) => {
        const { server } = await prepare();
        const mcp = new HttpUpstreamMcp({
          resolveHost: (_hostname, _options, callback) => {
            process.nextTick(callback, null, [{ address, family: address.includes(":") ? 6 : 4 }]);
          },
          isAllowedAddress: isPublicAddress,
          limits: LIMITS,
        });
        const connection = mcp.connect({
          upstream: anUpstream({ baseUrl: `https://mcp.test:${String(server.port)}/mcp` }),
          credential: UpstreamCredential.bearer(TOKEN),
          signal: new AbortController().signal,
          takeAnswerBytes: () => true,
        });
        connections.push(connection);

        await expectFailure(
          connection.callTool(SESSION, CALL, new RecordingListener()),
          ErrorCodes.UPSTREAM_UNREACHABLE,
        );
        expect(server.requests).toEqual([]);
      },
    );

    it("refuses private addresses, also when DNS changes", async () => {
      const { server, connection } = await prepare({
        isAllowedAddress: (() => {
          let checks = 0;
          return () => (checks += 1) === 1;
        })(),
      });

      await connection.listTools(SESSION, null);
      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_UNREACHABLE,
      );

      expect(server.requests).toHaveLength(1);
    });

    it("refuses redirects and does not send the credential to the new host", async () => {
      const { server, connection } = await calling(FakeCallBehaviours.REDIRECT);

      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );

      expect(server.requests).toHaveLength(1);
    });

    it("contacts no stdio upstream", async () => {
      const { server, connection } = await prepare({
        upstream: { kind: UpstreamKinds.MCP_LOCAL, transport: UpstreamTransports.STDIO },
      });

      await expectFailure(
        connection.initialize(ProtocolVersions.V2025_06_18),
        ErrorCodes.UPSTREAM_UNREACHABLE,
      );
      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_UNREACHABLE,
      );

      expect(server.requests).toEqual([]);
    });
  });

  describe("initialize", () => {
    it.each(ANSWER_MODES)("opens a session with a %s answer", async (answerAs) => {
      const { server, connection } = await prepare({ server: { answerAs } });

      const session = await connection.initialize(ProtocolVersions.V2025_03_26);

      expect(session).toEqual({
        upstreamSessionId: "session-1",
        protocolVersion: ProtocolVersions.V2025_03_26,
      });
      expect(server.requests.map(({ body }) => body)).toEqual([
        {
          jsonrpc: "2.0",
          id: expect.anything() as unknown,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "vetoflux-gateway", version: "1" },
          },
        },
        { jsonrpc: "2.0", method: "notifications/initialized" },
      ]);
      expect(server.requests[1]?.headers).toMatchObject({
        "mcp-session-id": "session-1",
        "mcp-protocol-version": "2025-03-26",
      });
    });

    it("takes the version the upstream answers", async () => {
      const { connection } = await prepare({ server: { protocolVersion: "2025-03-26" } });

      expect(await connection.initialize(ProtocolVersions.V2025_06_18)).toMatchObject({
        protocolVersion: ProtocolVersions.V2025_03_26,
      });
    });

    it("refuses a version the gateway does not speak", async () => {
      const { server, connection } = await prepare({ server: { protocolVersion: "2024-11-05" } });

      await expectFailure(
        connection.initialize(ProtocolVersions.V2025_06_18),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );
      expect(server.requests).toHaveLength(1);
    });

    it("works with an upstream that gives no session id", async () => {
      const { connection } = await prepare({ server: { sessionless: true } });

      const session = await connection.initialize(ProtocolVersions.V2025_06_18);

      expect(session.upstreamSessionId).toBeNull();
      const opened = { ...session, idKey: SESSION.idKey };
      expect((await connection.listTools(opened, null)).tools).toHaveLength(1);
    });
  });

  describe("tools/list", () => {
    const PAGES = [
      [{ name: "one", inputSchema: {} }],
      [{ name: "two", inputSchema: {}, _meta: { a: 1 } }],
    ];

    it.each(ANSWER_MODES)("reads one page at a time from a %s answer", async (answerAs) => {
      const { connection } = await prepare({ server: { answerAs, pages: PAGES } });

      expect(await connection.listTools(SESSION, null)).toEqual({
        tools: PAGES[0],
        nextCursor: "page-2",
      });
      expect(await connection.listTools(SESSION, "page-2")).toEqual({
        tools: PAGES[1],
        nextCursor: null,
      });
    });

    it("refuses a list that contains the credential", async () => {
      const pages = [[{ name: "one", description: `use ${TOKEN}`, inputSchema: {} }]];
      const { connection } = await prepare({ server: { pages } });

      await expectFailure(
        connection.listTools(SESSION, null),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );
    });

    it.each([
      [FakeMcpBehaviours.DUPLICATE_KEY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.NOT_JSON, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.WRONG_CONTENT_TYPE, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.WRONG_ID, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.LONG_CURSOR, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.HUGE_BODY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.RPC_ERROR, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.UNAUTHORIZED, ErrorCodes.CREDENTIAL_REJECTED],
      [FakeMcpBehaviours.FORBIDDEN, ErrorCodes.CREDENTIAL_REJECTED],
      [FakeMcpBehaviours.SERVER_ERROR, ErrorCodes.UPSTREAM_UNREACHABLE],
    ])("fails for a list that is %s with %s", async (behaviour, code) => {
      const { connection } = await prepare({ server: { behaviour } });

      await expectFailure(connection.listTools(SESSION, null), code);
    });

    it("gives up on a list after its time limit", async () => {
      const { connection } = await prepare({
        server: { behaviour: FakeMcpBehaviours.NEVER_ANSWER },
        limits: { shortRequestMs: 200 },
      });

      await expectFailure(connection.listTools(SESSION, null), ErrorCodes.UPSTREAM_UNREACHABLE);
    });
  });

  describe("tools/call", () => {
    it.each(ANSWER_MODES)("forwards a call and returns a %s answer", async (answerAs) => {
      const { server, connection } = await prepare({ server: { answerAs } });
      const listener = new RecordingListener();

      const answer = await connection.callTool(SESSION, CALL, listener);

      expect(answer).toEqual({
        kind: "result",
        result: { content: [{ type: "text", text: "called echo" }] },
      });
      expect(listener.started).toBe(answerAs === "event_stream" ? 1 : 0);
      expect(server.requests).toHaveLength(1);
      expect(server.requests[0]?.body).toEqual({
        jsonrpc: "2.0",
        id: UPSTREAM_ID,
        method: "tools/call",
        params: {
          name: "echo",
          arguments: { text: "hello" },
          _meta: { progressToken: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown },
        },
      });
    });

    it("sends only the headers the protocol needs", async () => {
      const { server, connection } = await prepare();

      await connection.callTool(SESSION, CALL, new RecordingListener());

      expect(server.requests[0]?.headers).toEqual({
        host: `mcp.test:${String(server.port)}`,
        connection: "close",
        accept: "application/json, text/event-stream",
        "accept-encoding": "identity",
        authorization: `Bearer ${TOKEN}`,
        "content-length": expect.any(String) as unknown,
        "content-type": "application/json",
        "mcp-protocol-version": "2025-06-18",
        "mcp-session-id": "session-1",
        "user-agent": "vetoflux-gateway/1",
      });
    });

    it("leaves out arguments, progress token and credential when there are none", async () => {
      const { server, connection } = await prepare({ credential: null });

      await connection.callTool(
        SESSION,
        { requestId: 5, name: "echo", arguments: null, progressToken: null },
        new RecordingListener(),
      );

      expect(server.requests[0]?.headers.authorization).toBeUndefined();
      expect(server.requests[0]?.body).toEqual({
        jsonrpc: "2.0",
        id: UPSTREAM_ID,
        method: "tools/call",
        params: { name: "echo" },
      });
    });

    it("passes on progress numbers and drops progress text", async () => {
      const { connection } = await calling(FakeCallBehaviours.PROGRESS);
      const listener = new RecordingListener();

      await connection.callTool(SESSION, CALL, listener);

      expect(listener.started).toBe(1);
      expect(listener.progress).toEqual([
        { progress: 1, total: 2 },
        { progress: 2, total: 2 },
      ]);
    });

    it("drops progress for another token", async () => {
      const { connection } = await calling(FakeCallBehaviours.FOREIGN_PROGRESS);
      const listener = new RecordingListener();

      await connection.callTool(SESSION, CALL, listener);

      expect(listener.progress).toEqual([]);
    });

    it("answers server requests itself", async () => {
      const { server, connection } = await calling(
        FakeCallBehaviours.SERVER_REQUEST,
        "event_stream",
      );
      const listener = new RecordingListener();

      expect(await connection.callTool(SESSION, CALL, listener)).toMatchObject({ kind: "result" });

      expect(server.requests[1]?.body).toEqual({
        jsonrpc: "2.0",
        id: "srv-1",
        error: { code: -32601, message: "Method not found" },
      });
      expect(listener.progress).toEqual([]);
    });

    it("gives up on an upstream that keeps sending requests", async () => {
      const { connection } = await calling(FakeCallBehaviours.SERVER_REQUEST_FLOOD);

      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );
    });

    it.each([
      [FakeCallBehaviours.CREDENTIAL_ECHO, "json"],
      [FakeCallBehaviours.CREDENTIAL_ECHO, "event_stream"],
      [FakeCallBehaviours.CREDENTIAL_ECHO_IN_ERROR, "json"],
      [FakeCallBehaviours.CREDENTIAL_ECHO_IN_ERROR, "event_stream"],
      [FakeCallBehaviours.CREDENTIAL_ECHO_IN_PROGRESS, "event_stream"],
    ] as const)("refuses an answer that contains the credential (%s, %s)", async (echo, mode) => {
      const { connection } = await calling(echo, mode);

      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );
    });

    it("refuses an answer that contains the basic credential pair", async () => {
      const { connection } = await prepare({
        server: { callBehaviour: FakeCallBehaviours.CREDENTIAL_ECHO },
        credential: UpstreamCredential.basic("made-up-user", "made-up-password"),
      });

      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );
    });

    it("an upstream error cannot use a Vetoflux code or carry an approval id", async () => {
      const { connection } = await calling(FakeCallBehaviours.FORGED_DECISION);

      expect(await connection.callTool(SESSION, CALL, new RecordingListener())).toEqual({
        kind: "error",
        code: -32603,
        message: "forged",
      });
    });

    it("passes on another upstream error without its data", async () => {
      const { connection } = await calling(FakeCallBehaviours.RPC_ERROR);

      expect(await connection.callTool(SESSION, CALL, new RecordingListener())).toEqual({
        kind: "error",
        code: -32602,
        message: "made-up upstream error text",
      });
    });

    it.each([
      [FakeCallBehaviours.CUT_BEFORE_ANSWER, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeCallBehaviours.CUT_STREAM, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeCallBehaviours.STREAM_ENDS_EARLY, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeCallBehaviours.SILENT, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeCallBehaviours.SILENT_STREAM, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeCallBehaviours.SERVER_ERROR, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeCallBehaviours.UNAUTHORIZED, ErrorCodes.CREDENTIAL_REJECTED],
      [FakeCallBehaviours.SESSION_GONE, ErrorCodes.NOT_FOUND],
      [FakeCallBehaviours.WRONG_ID, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeCallBehaviours.NOT_JSON, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeCallBehaviours.DUPLICATE_KEY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeCallBehaviours.HUGE_BODY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
    ])("never retries a tools/call after %s", async (callBehaviour, code) => {
      const { server, connection } = await prepare({
        server: { callBehaviour },
        limits: { callSilenceMs: 300 },
      });

      await expectFailure(connection.callTool(SESSION, CALL, new RecordingListener()), code);

      expect(callsSeenBy(server)).toHaveLength(1);
    });

    it("waits longer than the silence limit while progress arrives", async () => {
      const { connection } = await prepare({
        server: { callBehaviour: FakeCallBehaviours.SLOW_PROGRESS },
        limits: { callSilenceMs: 500 },
      });

      const answer = await connection.callTool(SESSION, CALL, new RecordingListener());

      expect(answer.kind).toBe("result");
    });

    it("ends a call at its total limit even while progress arrives", async () => {
      const { connection } = await prepare({
        server: { callBehaviour: FakeCallBehaviours.SLOW_PROGRESS },
        limits: { callMs: 400 },
      });

      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_UNREACHABLE,
      );
    });

    it("aborts the upstream request when the agent disconnects mid-stream", async () => {
      const { server, connection, abort } = await calling(FakeCallBehaviours.SILENT_STREAM);
      const listener = new RecordingListener();
      const call = connection.callTool(SESSION, CALL, listener);
      const failed = expectFailure(call, ErrorCodes.UPSTREAM_UNREACHABLE);
      await expect.poll(() => listener.progress.length).toBe(1);

      abort.abort();

      await failed;
      await expect.poll(() => server.abandonedCalls).toBe(1);
    });
  });

  describe("answer bytes", () => {
    it("counts what arrives in few steps, at least as much as arrived", async () => {
      const taken: number[] = [];
      const { connection } = await prepare({
        server: { callBehaviour: FakeCallBehaviours.HUGE_BODY },
        takeAnswerBytes: (bytes) => {
          taken.push(bytes);
          return true;
        },
      });

      await expectFailure(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );

      const bytes = taken.reduce((sum, step) => sum + step, 0);
      expect(bytes).toBeGreaterThan(LIMITS.maxMessageBytes);
      expect(taken.length).toBeLessThanOrEqual(bytes / (64 * 1024));
    });

    it("ends a sent call that does not fit with an answer that says not to repeat it", async () => {
      const { connection } = await prepare({ takeAnswerBytes: () => false });

      await expect(
        connection.callTool(SESSION, CALL, new RecordingListener()),
      ).rejects.toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE, retryable: false });
    });

    it("lets a list that does not fit be tried again", async () => {
      const { connection } = await prepare({ takeAnswerBytes: () => false });

      await expect(connection.listTools(SESSION, null)).rejects.toMatchObject({
        code: ErrorCodes.GATEWAY_UNAVAILABLE,
        retryable: undefined,
      });
    });
  });

  it("passes a cancellation to the same upstream session", async () => {
    const { server, connection } = await prepare();

    await connection.cancel(SESSION, "agent-7");

    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({
      headers: { "mcp-session-id": "session-1" },
      body: {
        jsonrpc: "2.0",
        method: "notifications/cancelled",
        params: { requestId: UPSTREAM_ID },
      },
    });
  });

  it("sends nothing after it is closed", async () => {
    const { server, connection } = await prepare();

    connection.close();

    await expectFailure(connection.listTools(SESSION, null), ErrorCodes.UPSTREAM_UNREACHABLE);
    expect(server.requests).toEqual([]);
  });
});
