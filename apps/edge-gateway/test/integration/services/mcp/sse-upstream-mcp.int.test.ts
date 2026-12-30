import { ErrorCodes, type ErrorCode } from "@vetoflux/errors";
import { isPublicAddress, type AddressPolicy, type ResolveHost } from "@vetoflux/mcp-transport";
import {
  createTestCertificate,
  FakeCallBehaviours,
  FakeMcpBehaviours,
  FakeMcpServer,
  type FakeCallBehaviour,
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
  upstreamSessionId: null,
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
const GATEWAY_ID = expect.stringMatching(/^vfg-/) as unknown;
const MESSAGES_URL = "/messages?session=1";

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
  resolveHost?: ResolveHost;
}

async function prepare(scenario: IScenario = {}) {
  const server = await FakeMcpServer.start({
    ...certificate,
    transport: "sse",
    ...scenario.server,
  });
  servers.push(server);
  const abort = new AbortController();
  const mcp = new HttpUpstreamMcp({
    resolveHost: scenario.resolveHost ?? resolveToLoopback,
    isAllowedAddress: scenario.isAllowedAddress ?? (() => true),
    limits: { ...LIMITS, ...scenario.limits },
  });
  const connection = mcp.connect({
    upstream: anUpstream({
      baseUrl: `https://mcp.test:${String(server.port)}/mcp`,
      transport: UpstreamTransports.SSE,
    }),
    credential:
      scenario.credential === undefined ? UpstreamCredential.bearer(TOKEN) : scenario.credential,
    signal: abort.signal,
    takeAnswerBytes: scenario.takeAnswerBytes ?? (() => true),
  });
  connections.push(connection);
  return { server, connection, abort };
}

function calling(callBehaviour: FakeCallBehaviour) {
  return prepare({ server: { callBehaviour } });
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

async function failureOf(
  work: Promise<unknown>,
  code: ErrorCode,
): Promise<{ retryable?: unknown }> {
  const error: unknown = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toMatchObject({ code });
  expect(inspect(error, { depth: 10 })).not.toContain(TOKEN);
  expect(inspect(error, { depth: 10 })).not.toContain("made-up upstream error text");
  return error as { retryable?: unknown };
}

function methodsSeenBy(server: FakeMcpServer): unknown[] {
  return server.requests.map(
    ({ method, body }) => (body as { method?: string } | null)?.method ?? method,
  );
}

function callsSeenBy(server: FakeMcpServer): number {
  return methodsSeenBy(server).filter((method) => method === "tools/call").length;
}

const HANDSHAKE = ["GET", "initialize", "notifications/initialized"];

describe("HttpUpstreamMcp over SSE", () => {
  describe("addresses and endpoints", () => {
    it.each(["127.0.0.1", "10.0.0.1", "169.254.169.254", "::1", "fe80::1"])(
      "refuses private, loopback, link-local and metadata addresses (%s)",
      async (address) => {
        const { server, connection } = await prepare({
          resolveHost: (_hostname, _options, callback) => {
            process.nextTick(callback, null, [{ address, family: address.includes(":") ? 6 : 4 }]);
          },
          isAllowedAddress: isPublicAddress,
        });

        await failureOf(
          connection.callTool(SESSION, CALL, new RecordingListener()),
          ErrorCodes.UPSTREAM_UNREACHABLE,
        );
        expect(server.requests).toEqual([]);
      },
    );

    it("checks the address again before a message is sent, also when DNS changes", async () => {
      let checks = 0;
      const { server, connection } = await prepare({
        isAllowedAddress: () => (checks += 1) === 1,
      });

      await failureOf(connection.prepareCall(), ErrorCodes.UPSTREAM_UNREACHABLE);

      expect(methodsSeenBy(server)).toEqual(["GET"]);
    });

    it("refuses an endpoint on another origin and sends nothing there", async () => {
      const { server, connection } = await prepare({
        server: { behaviour: FakeMcpBehaviours.FOREIGN_ENDPOINT },
      });

      await failureOf(connection.prepareCall(), ErrorCodes.UPSTREAM_INVALID_RESPONSE);

      expect(methodsSeenBy(server)).toEqual(["GET"]);
    });

    it("refuses redirects and does not send the credential to the new host", async () => {
      const { server, connection } = await prepare({
        server: { behaviour: FakeMcpBehaviours.REDIRECT },
      });

      await failureOf(connection.prepareCall(), ErrorCodes.UPSTREAM_INVALID_RESPONSE);

      expect(server.requests).toHaveLength(1);
    });
  });

  describe("handshake", () => {
    it("opens the stream, initializes with 2024-11-05 and keeps the agent's version", async () => {
      const { server, connection } = await prepare();

      const session = await connection.initialize(ProtocolVersions.V2025_03_26);

      expect(session).toEqual({
        upstreamSessionId: null,
        protocolVersion: ProtocolVersions.V2025_03_26,
      });
      expect(server.requests.map(({ method, url }) => [method, url])).toEqual([
        ["GET", "/mcp"],
        ["POST", MESSAGES_URL],
        ["POST", MESSAGES_URL],
      ]);
      expect(server.requests.slice(1).map(({ body }) => body)).toEqual([
        {
          jsonrpc: "2.0",
          id: GATEWAY_ID,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "vetoflux-gateway", version: "1" },
          },
        },
        { jsonrpc: "2.0", method: "notifications/initialized" },
      ]);
    });

    it.each(["2025-03-26", "2025-06-18", "1999-01-01"])(
      "refuses an upstream that answers version %s",
      async (protocolVersion) => {
        const { server, connection } = await prepare({ server: { protocolVersion } });

        await failureOf(
          connection.initialize(ProtocolVersions.V2025_06_18),
          ErrorCodes.UPSTREAM_INVALID_RESPONSE,
        );
        expect(methodsSeenBy(server)).toEqual(["GET", "initialize"]);
      },
    );

    it("prepares a call with the handshake alone, and reports that it waited", async () => {
      const { server, connection } = await prepare();

      expect(await connection.prepareCall()).toBe(true);

      expect(methodsSeenBy(server)).toEqual(HANDSHAKE);
    });

    it("sends only the headers the protocol needs, with the credential on each request", async () => {
      const { server, connection } = await prepare();

      await connection.callTool(
        { ...SESSION, upstreamSessionId: "session-1" },
        CALL,
        new RecordingListener(),
      );

      const common = {
        host: `mcp.test:${String(server.port)}`,
        connection: "close",
        "accept-encoding": "identity",
        authorization: `Bearer ${TOKEN}`,
        "user-agent": "vetoflux-gateway/1",
      };
      const [stream, ...messages] = server.requests.map(({ headers }) => headers);
      expect(stream).toEqual({ ...common, accept: "text/event-stream" });
      expect(messages).toHaveLength(3);
      for (const headers of messages) {
        const posted = { ...headers };
        delete posted.accept;
        expect(posted).toEqual({
          ...common,
          "content-type": "application/json",
          "content-length": expect.any(String) as unknown,
        });
      }
    });

    it.each([
      [FakeMcpBehaviours.SERVER_ERROR, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeMcpBehaviours.UNAUTHORIZED, ErrorCodes.CREDENTIAL_REJECTED],
      [FakeMcpBehaviours.FORBIDDEN, ErrorCodes.CREDENTIAL_REJECTED],
    ])("fails a handshake that is %s with %s", async (behaviour, code) => {
      const { server, connection } = await prepare({ server: { behaviour } });

      await failureOf(connection.prepareCall(), code);

      expect(callsSeenBy(server)).toBe(0);
    });

    it.each([
      ["prepareCall", (connection: IUpstreamConnection) => connection.prepareCall()],
      [
        "callTool",
        (connection: IUpstreamConnection) =>
          connection.callTool(SESSION, CALL, new RecordingListener()),
      ],
    ])(
      "gives up a silent handshake in %s at the short limit, as a call never sent",
      async (_name, start) => {
        const { server, connection } = await prepare({
          server: { behaviour: FakeMcpBehaviours.NEVER_ANSWER },
          limits: { shortRequestMs: 300, callSilenceMs: 5000, callMs: 10_000 },
        });
        const startedAt = performance.now();

        const error = await failureOf(start(connection), ErrorCodes.UPSTREAM_UNREACHABLE);

        expect(performance.now() - startedAt).toBeLessThan(2000);
        expect(error.retryable).not.toBe(false);
        expect(callsSeenBy(server)).toBe(0);
      },
    );

    it("keeps a call open longer than the handshake limit", async () => {
      const { connection } = await prepare({
        server: { callBehaviour: FakeCallBehaviours.SLOW_PROGRESS },
        limits: { shortRequestMs: 500 },
      });

      await connection.prepareCall();
      const answer = await connection.callTool(SESSION, CALL, new RecordingListener());

      expect(answer.kind).toBe("result");
    });
  });

  describe("tools/list", () => {
    const PAGES = [
      [{ name: "one", inputSchema: {} }],
      [{ name: "two", inputSchema: {}, _meta: { a: 1 } }],
    ];

    it("reads several pages over one stream and one handshake", async () => {
      const { server, connection } = await prepare({ server: { pages: PAGES } });

      expect(await connection.listTools(SESSION, null)).toEqual({
        tools: PAGES[0],
        nextCursor: "page-2",
      });
      expect(await connection.listTools(SESSION, "page-2")).toEqual({
        tools: PAGES[1],
        nextCursor: null,
      });
      expect(methodsSeenBy(server)).toEqual([...HANDSHAKE, "tools/list", "tools/list"]);
    });

    it("refuses a list that contains the credential", async () => {
      const pages = [[{ name: "one", description: `use ${TOKEN}`, inputSchema: {} }]];
      const { connection } = await prepare({ server: { pages } });

      await failureOf(connection.listTools(SESSION, null), ErrorCodes.UPSTREAM_INVALID_RESPONSE);
    });

    it.each([
      [FakeMcpBehaviours.DUPLICATE_KEY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.NOT_JSON, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.WRONG_ID, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.LONG_CURSOR, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.HUGE_BODY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.RPC_ERROR, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeMcpBehaviours.STREAM_ENDS_EARLY, ErrorCodes.UPSTREAM_UNREACHABLE],
    ])("fails for a list that is %s with %s", async (behaviour, code) => {
      const { connection } = await prepare({ server: { behaviour } });

      await failureOf(connection.listTools(SESSION, null), code);
    });

    it("answers server requests itself", async () => {
      const { server, connection } = await prepare({
        server: { behaviour: FakeMcpBehaviours.SERVER_REQUEST },
      });

      expect((await connection.listTools(SESSION, null)).tools).toHaveLength(1);

      expect(server.requests.at(-1)?.body).toEqual({
        jsonrpc: "2.0",
        id: "srv-1",
        error: { code: -32601, message: "Method not found" },
      });
    });
  });

  describe("tools/call", () => {
    it("sends the call once, after the stream is announced, and returns its answer", async () => {
      const { server, connection } = await prepare();
      const sentAtStart: number[] = [];
      const listener: ICallListener = {
        streamStarted: () => sentAtStart.push(callsSeenBy(server)),
        progressed: () => undefined,
      };
      await connection.prepareCall();

      const answer = await connection.callTool(SESSION, CALL, listener);

      expect(answer).toEqual({
        kind: "result",
        result: { content: [{ type: "text", text: "called echo" }] },
      });
      expect(sentAtStart).toEqual([0]);
      expect(methodsSeenBy(server)).toEqual([...HANDSHAKE, "tools/call"]);
      expect(server.requests.at(-1)?.body).toEqual({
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

    it("does the handshake itself when the call was not prepared", async () => {
      const { server, connection } = await prepare({ credential: null });

      await connection.callTool(
        SESSION,
        { requestId: 5, name: "echo", arguments: null, progressToken: null },
        new RecordingListener(),
      );

      expect(methodsSeenBy(server)).toEqual([...HANDSHAKE, "tools/call"]);
      expect(server.requests.map(({ headers }) => headers.authorization)).toEqual(
        Array(4).fill(undefined),
      );
      expect(server.requests.at(-1)?.body).toEqual({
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
      const { server, connection } = await calling(FakeCallBehaviours.SERVER_REQUEST);

      expect(await connection.callTool(SESSION, CALL, new RecordingListener())).toMatchObject({
        kind: "result",
      });

      expect(server.requests.at(-1)?.body).toEqual({
        jsonrpc: "2.0",
        id: "srv-1",
        error: { code: -32601, message: "Method not found" },
      });
    });

    it("gives up on an upstream that keeps sending requests", async () => {
      const { server, connection } = await calling(FakeCallBehaviours.SERVER_REQUEST_FLOOD);

      await failureOf(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );

      const afterCall = methodsSeenBy(server).length - HANDSHAKE.length - 1;
      expect(afterCall).toBeLessThanOrEqual(LIMITS.maxServerRequests);
    });

    it.each([
      FakeCallBehaviours.CREDENTIAL_ECHO,
      FakeCallBehaviours.CREDENTIAL_ECHO_IN_ERROR,
      FakeCallBehaviours.CREDENTIAL_ECHO_IN_PROGRESS,
    ])("refuses an answer that contains the credential (%s)", async (echo) => {
      const { connection } = await calling(echo);

      await failureOf(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      );
    });

    it("refuses an answer that contains the basic credential pair", async () => {
      const { connection } = await prepare({
        server: { callBehaviour: FakeCallBehaviours.CREDENTIAL_ECHO },
        credential: UpstreamCredential.basic("made-up-user", "made-up-password"),
      });

      await failureOf(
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
      [FakeCallBehaviours.SESSION_GONE, ErrorCodes.UPSTREAM_UNREACHABLE],
      [FakeCallBehaviours.REDIRECT, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeCallBehaviours.UNAUTHORIZED, ErrorCodes.CREDENTIAL_REJECTED],
      [FakeCallBehaviours.WRONG_ID, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeCallBehaviours.NOT_JSON, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeCallBehaviours.DUPLICATE_KEY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
      [FakeCallBehaviours.HUGE_BODY, ErrorCodes.UPSTREAM_INVALID_RESPONSE],
    ])("never retries a tools/call after %s", async (callBehaviour, code) => {
      const { server, connection } = await prepare({
        server: { callBehaviour },
        limits: { callSilenceMs: 300 },
      });

      const error = await failureOf(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        code,
      );

      expect(error.retryable).not.toBe(true);
      // Undefined means the code's default, which is retryable for an unreachable upstream.
      if (code === ErrorCodes.UPSTREAM_UNREACHABLE) expect(error.retryable).toBe(false);
      expect(callsSeenBy(server)).toBe(1);
      expect(methodsSeenBy(server).filter((method) => method === "GET")).toHaveLength(1);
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
        limits: { callMs: 500 },
      });

      const error = await failureOf(
        connection.callTool(SESSION, CALL, new RecordingListener()),
        ErrorCodes.UPSTREAM_UNREACHABLE,
      );

      expect(error.retryable).toBe(false);
    });

    it.each([
      [
        "the agent disconnects",
        ({ abort }: { abort: AbortController }) => {
          abort.abort();
        },
      ],
      [
        "the connection is closed",
        ({ connection }: { connection: IUpstreamConnection }) => {
          connection.close();
        },
      ],
    ])("closes the upstream stream when %s", async (_case, leave) => {
      const prepared = await calling(FakeCallBehaviours.SILENT_STREAM);
      const listener = new RecordingListener();
      const call = prepared.connection.callTool(SESSION, CALL, listener);
      const failed = failureOf(call, ErrorCodes.UPSTREAM_UNREACHABLE);
      await expect.poll(() => listener.progress.length).toBe(1);

      leave(prepared);

      await failed;
      await expect.poll(() => prepared.server.abandonedCalls).toBe(1);
    });
  });

  it("ends a sent call whose answer does not fit, and says not to repeat it", async () => {
    let steps = 0;
    const { connection } = await prepare({
      server: { callBehaviour: FakeCallBehaviours.HUGE_BODY },
      takeAnswerBytes: () => (steps += 1) === 1,
    });

    await expect(connection.callTool(SESSION, CALL, new RecordingListener())).rejects.toMatchObject(
      { code: ErrorCodes.GATEWAY_UNAVAILABLE, retryable: false },
    );
  });

  it("may be tried again when not even the handshake fits", async () => {
    const { connection } = await prepare({ takeAnswerBytes: () => false });

    await expect(connection.callTool(SESSION, CALL, new RecordingListener())).rejects.toMatchObject(
      { code: ErrorCodes.GATEWAY_UNAVAILABLE, retryable: undefined },
    );
  });

  it("contacts nothing for a cancellation, because each request has its own session", async () => {
    const { server, connection } = await prepare();

    await connection.cancel(SESSION, "agent-7");

    expect(server.requests).toEqual([]);
  });

  it("sends nothing after it is closed", async () => {
    const { server, connection } = await prepare();

    connection.close();

    await failureOf(connection.listTools(SESSION, null), ErrorCodes.UPSTREAM_UNREACHABLE);
    expect(server.requests).toEqual([]);
  });
});
