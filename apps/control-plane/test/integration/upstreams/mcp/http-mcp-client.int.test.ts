import { ErrorCodes } from "@vetoflux/errors";
import {
  createTestCertificate,
  FakeMcpBehaviours,
  FakeMcpServer,
  type FakeMcpAnswerMode,
  type FakeMcpBehaviour,
  type IFakeMcpRequest,
  type ITestCertificate,
} from "@vetoflux/testkit/mcp";
import type { LookupAddress } from "node:dns";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../../src/modules/upstreams/domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamTransports } from "../../../../src/modules/upstreams/domain/enums/upstream-transport.enum.ts";
import { AuthHeaderName } from "../../../../src/modules/upstreams/domain/value-objects/auth-header-name.value-object.ts";
import { UpstreamBaseUrl } from "../../../../src/modules/upstreams/domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamCredential } from "../../../../src/modules/upstreams/domain/value-objects/upstream-credential.value-object.ts";
import { GuardedHttpsTransport } from "../../../../src/modules/upstreams/infrastructure/services/http/guarded-https-transport.ts";
import type { ResolveHost } from "../../../../src/modules/upstreams/infrastructure/services/http/pinned-lookup.ts";
import {
  HttpMcpClient,
  type IMcpClientLimits,
} from "../../../../src/modules/upstreams/infrastructure/services/mcp/http-mcp-client.ts";

const DEFAULT_LIMITS: IMcpClientLimits = {
  maxEventBytes: 1024 * 1024,
  maxPages: 20,
  maxTools: 1000,
  maxCursorLength: 1024,
  maxServerRequests: 20,
  endSessionMs: 1000,
};
const OPERATION_MS = 5000;
const SILENT_OPERATION_MS = 400;

const SECRET = "made-up-secret-for-tests-0001";
const USERNAME = "made-up-user";
const PASSWORD = "made-up-password-0002";
const BASIC_VALUE = Buffer.from(`${USERNAME}:${PASSWORD}`).toString("base64");

interface IVariant {
  name: string;
  transport: "streamable_http" | "sse";
  answerAs: FakeMcpAnswerMode;
}

const JSON_ANSWERS: IVariant = {
  name: "Streamable HTTP with JSON answers",
  transport: UpstreamTransports.STREAMABLE_HTTP,
  answerAs: "json",
};
const EVENT_ANSWERS: IVariant = {
  name: "Streamable HTTP with event stream answers",
  transport: UpstreamTransports.STREAMABLE_HTTP,
  answerAs: "event_stream",
};
const SSE: IVariant = { name: "SSE", transport: UpstreamTransports.SSE, answerAs: "json" };

const EVERY_VARIANT = [JSON_ANSWERS, EVENT_ANSWERS, SSE];
const STREAMABLE = [JSON_ANSWERS, EVENT_ANSWERS];
const EVENT_STREAMS = [EVENT_ANSWERS, SSE];

const tool = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  inputSchema: { type: "object" },
  ...extra,
});

const PAGES = [
  [
    tool("search", {
      title: "Caf\u00e9 search \u{1f50d}",
      description: "Finds things",
      outputSchema: { type: "object", properties: { hits: { type: "integer" } } },
      annotations: { readOnlyHint: true },
      _meta: { "example.com/x": [1, null, "y"] },
    }),
    tool("fetch"),
  ],
  [tool("write")],
  [tool("delete")],
];

let certificate: ITestCertificate;
let originalCertificates: string[];
const servers: FakeMcpServer[] = [];

beforeAll(() => {
  certificate = createTestCertificate(["mcp.test", "*.mcp.test"]);
  originalCertificates = getCACertificates("default");
  // Security: the transport has no CA option, so the test trusts its certificate process-wide.
  setDefaultCACertificates([...originalCertificates, certificate.cert]);
});

afterAll(() => {
  setDefaultCACertificates(originalCertificates);
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const server of servers.splice(0)) await server.close();
});

const resolveToFakeServer: ResolveHost = (_hostname, _options, callback) => {
  const addresses: LookupAddress[] = [{ address: "127.0.0.1", family: 4 }];
  process.nextTick(callback, null, addresses);
};

interface IScenario {
  variant?: IVariant;
  behaviour?: FakeMcpBehaviour;
  pages?: readonly (readonly unknown[])[];
  protocolVersion?: string;
  limits?: Partial<IMcpClientLimits>;
  operationMs?: number;
  credential?: UpstreamCredential;
  authHeaderName?: string | undefined;
}

async function prepare(scenario: IScenario = {}) {
  const variant = scenario.variant ?? JSON_ANSWERS;
  const server = await FakeMcpServer.start({
    ...certificate,
    transport: variant.transport,
    answerAs: variant.answerAs,
    pages: scenario.pages ?? PAGES,
    ...(scenario.behaviour === undefined ? {} : { behaviour: scenario.behaviour }),
    ...(scenario.protocolVersion === undefined
      ? {}
      : { protocolVersion: scenario.protocolVersion }),
  });
  servers.push(server);
  const transport = new GuardedHttpsTransport({
    resolveHost: resolveToFakeServer,
    isAllowedAddress: (ip) => ip === "127.0.0.1",
    limits: {
      connectMs: 2000,
      operationMs: scenario.operationMs ?? OPERATION_MS,
      maxResponseBytes: 4 * 1024 * 1024,
    },
  });
  const client = new HttpMcpClient({
    transport,
    limits: { ...DEFAULT_LIMITS, ...scenario.limits },
  });
  const list = () =>
    client.listTools(
      {
        baseUrl: UpstreamBaseUrl.create(`https://mcp.test:${String(server.port)}/mcp`),
        transport: variant.transport,
        authHeaderName:
          scenario.authHeaderName === undefined
            ? null
            : AuthHeaderName.create(scenario.authHeaderName),
      },
      scenario.credential ?? null,
    );
  return { server, list };
}

async function listTools(scenario: IScenario = {}) {
  const { server, list } = await prepare(scenario);
  return { server, result: await list() };
}

const listed = (tools: readonly unknown[]) => ({
  outcome: "listed",
  tools,
  durationMs: expect.any(Number) as number,
});

const failed = (failure: UpstreamSyncFailure) => ({ outcome: "failed", failure });

interface IRpcBody {
  id?: unknown;
  method?: string;
  params?: { protocolVersion?: string; cursor?: string; capabilities?: unknown };
}

const rpcBody = (request: IFakeMcpRequest): IRpcBody => request.body ?? {};

const callsOf = (server: FakeMcpServer, method: string): IRpcBody[] =>
  server.requests.map(rpcBody).filter((body) => body.method === method);

const repliesToServer = (server: FakeMcpServer): IRpcBody[] =>
  server.requests
    .map(rpcBody)
    .filter((body) => typeof body.id === "string" && body.id.startsWith("srv-"));

describe.each(EVERY_VARIANT)("HttpMcpClient over $name", (variant) => {
  it("lists the tools of all pages in order, unchanged", async () => {
    const { server, result } = await listTools({ variant });

    expect(result).toEqual(listed(PAGES.flat()));
    expect(callsOf(server, "tools/list").map((body) => body.params?.cursor)).toEqual([
      undefined,
      "page-2",
      "page-3",
    ]);
  });
});

describe("HttpMcpClient Streamable HTTP flow", () => {
  it.each(STREAMABLE)("initializes, lists and ends the session with $name", async (variant) => {
    const { server, result } = await listTools({ variant });

    expect(result).toMatchObject({ outcome: "listed" });
    const steps = server.requests.map((request) =>
      request.method === "POST" ? rpcBody(request).method : request.method,
    );
    expect(steps).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/list",
      "tools/list",
      "tools/list",
      "DELETE",
    ]);
    expect(callsOf(server, "initialize")[0]?.params).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "vetoflux-sync" },
    });
    expect(callsOf(server, "initialize")[0]?.params?.capabilities).toEqual({});
    for (const { headers } of server.requests.slice(1)) {
      expect(headers["mcp-session-id"]).toBe("session-1");
      expect(headers["mcp-protocol-version"]).toBe("2025-06-18");
    }
    for (const { headers } of server.requests.filter(({ method }) => method === "POST")) {
      expect(headers.accept).toBe("application/json, text/event-stream");
    }
  });

  it("accepts a 2025-03-26 answer and then sends that version", async () => {
    const { server, result } = await listTools({ protocolVersion: "2025-03-26" });

    expect(result).toEqual(listed(PAGES.flat()));
    const later = server.requests.slice(1).map(({ headers }) => headers["mcp-protocol-version"]);
    expect(new Set(later)).toEqual(new Set(["2025-03-26"]));
  });

  it.each(["2024-11-05", "2099-01-01"])("refuses a %s answer", async (protocolVersion) => {
    const { server, result } = await listTools({ protocolVersion });

    expect(result).toEqual(failed(UpstreamSyncFailures.INVALID_RESPONSE));
    expect(callsOf(server, "tools/list")).toEqual([]);
  });

  it("does not wait long for a server that never ends the session", async () => {
    const { server, list } = await prepare({
      behaviour: FakeMcpBehaviours.HANGS_ON_DELETE,
      limits: { endSessionMs: 200 },
    });
    const startedAt = Date.now();

    const result = await list();
    const elapsed = Date.now() - startedAt;

    expect(result).toEqual(listed(PAGES.flat()));
    expect(server.requests.at(-1)?.method).toBe("DELETE");
    expect(elapsed).toBeLessThan(2000);
    const durationMs = result.outcome === "listed" ? result.durationMs : Number.NaN;
    expect(durationMs).toBeLessThanOrEqual(elapsed - 150);
  });
});

describe("HttpMcpClient SSE endpoint", () => {
  it("asks for protocol 2024-11-05", async () => {
    const { server, result } = await listTools({ variant: SSE });

    expect(result).toMatchObject({ outcome: "listed" });
    expect(callsOf(server, "initialize")[0]?.params?.protocolVersion).toBe("2024-11-05");
  });

  it("refuses an endpoint on another origin and sends nothing to it", async () => {
    const { server, result } = await listTools({
      variant: SSE,
      behaviour: FakeMcpBehaviours.FOREIGN_ENDPOINT,
    });

    expect(result).toEqual(failed(UpstreamSyncFailures.INVALID_RESPONSE));
    expect(server.requests.map(({ method }) => method)).toEqual(["GET"]);
  });
});

const FAILURES: {
  behaviour: FakeMcpBehaviour;
  failure: UpstreamSyncFailure;
  variants: IVariant[];
  operationMs?: number;
}[] = [
  { behaviour: "repeated_cursor", failure: "invalid_response", variants: EVERY_VARIANT },
  { behaviour: "long_cursor", failure: "invalid_response", variants: EVERY_VARIANT },
  { behaviour: "rpc_error", failure: "invalid_response", variants: EVERY_VARIANT },
  { behaviour: "wrong_id", failure: "invalid_response", variants: EVERY_VARIANT },
  { behaviour: "not_json", failure: "invalid_response", variants: EVERY_VARIANT },
  { behaviour: "wrong_content_type", failure: "invalid_response", variants: STREAMABLE },
  { behaviour: "duplicate_key", failure: "invalid_response", variants: EVERY_VARIANT },
  { behaviour: "stream_ends_early", failure: "invalid_response", variants: EVENT_STREAMS },
  { behaviour: "huge_body", failure: "too_large", variants: EVERY_VARIANT },
  { behaviour: "redirect", failure: "redirect_refused", variants: EVERY_VARIANT },
  { behaviour: "unauthorized", failure: "credential_rejected", variants: EVERY_VARIANT },
  { behaviour: "forbidden", failure: "credential_rejected", variants: EVERY_VARIANT },
  { behaviour: "server_error", failure: "http_status", variants: EVERY_VARIANT },
  {
    behaviour: "never_answer",
    failure: "timeout",
    variants: EVERY_VARIANT,
    operationMs: SILENT_OPERATION_MS,
  },
];

describe.each(FAILURES)("HttpMcpClient with a $behaviour server", (row) => {
  it.each(row.variants)(`fails with ${row.failure} over $name`, async (variant) => {
    const { result } = await listTools({
      variant,
      behaviour: row.behaviour,
      ...(row.operationMs === undefined ? {} : { operationMs: row.operationMs }),
    });

    expect(result).toEqual(failed(row.failure));
  });
});

describe.each(EVERY_VARIANT)("HttpMcpClient limits over $name", (variant) => {
  it("stops after 20 pages", async () => {
    const { server, result } = await listTools({
      variant,
      behaviour: FakeMcpBehaviours.ENDLESS_PAGES,
    });

    expect(result).toEqual(failed(UpstreamSyncFailures.TOO_LARGE));
    expect(callsOf(server, "tools/list")).toHaveLength(20);
  });

  const many = (count: number, prefix: string) =>
    Array.from({ length: count }, (_, index) => tool(`${prefix}-${String(index)}`));

  it("lists 1000 tools", async () => {
    const pages = [many(600, "a"), many(400, "b")];

    const { result } = await listTools({ variant, pages });

    expect(result).toEqual(listed(pages.flat()));
  });

  it("refuses more than 1000 tools over all pages", async () => {
    const { result } = await listTools({ variant, pages: [many(600, "a"), many(401, "b")] });

    expect(result).toEqual(failed(UpstreamSyncFailures.TOO_LARGE));
  });

  it("leaves duplicate tool names to the domain", async () => {
    const { result } = await listTools({ variant, behaviour: FakeMcpBehaviours.DUPLICATE_NAMES });

    expect(result).toEqual(listed([tool("twin"), tool("twin")]));
  });
});

describe.each(EVENT_STREAMS)("HttpMcpClient event stream over $name", (variant) => {
  it("refuses one event over the limit", async () => {
    const { result } = await listTools({
      variant,
      pages: [[tool("long", { description: "a".repeat(4096) })]],
      limits: { maxEventBytes: 1024 },
    });

    expect(result).toEqual(failed(UpstreamSyncFailures.TOO_LARGE));
  });

  it("answers a server request with method not found and does not act", async () => {
    const { server, result } = await listTools({
      variant,
      behaviour: FakeMcpBehaviours.SERVER_REQUEST,
    });

    expect(result).toEqual(listed(PAGES.flat()));
    expect(repliesToServer(server)).toStrictEqual([
      {
        jsonrpc: "2.0",
        id: "srv-1",
        error: { code: -32601, message: expect.any(String) as string },
      },
    ]);
  });

  it("gives up on a server that floods it with requests", async () => {
    const { server, result } = await listTools({
      variant,
      behaviour: FakeMcpBehaviours.SERVER_REQUEST_FLOOD,
    });

    expect(result).toEqual(failed(UpstreamSyncFailures.TOO_LARGE));
    expect(repliesToServer(server).length).toBeLessThanOrEqual(DEFAULT_LIMITS.maxServerRequests);
  });
});

const CREDENTIALS = [
  {
    name: "bearer",
    credential: () => UpstreamCredential.bearer(SECRET),
    authHeaderName: undefined,
    header: "authorization",
    value: `Bearer ${SECRET}`,
    hidden: [SECRET],
  },
  {
    name: "basic",
    credential: () => UpstreamCredential.basic(USERNAME, PASSWORD),
    authHeaderName: undefined,
    header: "authorization",
    value: `Basic ${BASIC_VALUE}`,
    hidden: [PASSWORD, BASIC_VALUE],
  },
  {
    name: "custom header",
    credential: () => UpstreamCredential.header(SECRET),
    authHeaderName: "X-Api-Key",
    header: "x-api-key",
    value: SECRET,
    hidden: [SECRET],
  },
];

describe("HttpMcpClient with a fault on our side", () => {
  it("throws, without a request, when a custom-header credential has no header name", async () => {
    const { server, list } = await prepare({ credential: UpstreamCredential.header(SECRET) });

    await expect(list()).rejects.toMatchObject({ code: ErrorCodes.INTERNAL });
    expect(server.requests).toEqual([]);
  });
});

const OUTPUT_METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;

function watchOutput() {
  return [
    ...OUTPUT_METHODS.map((method) => vi.spyOn(console, method)),
    vi.spyOn(process.stdout, "write"),
    vi.spyOn(process.stderr, "write"),
  ];
}

describe.each(CREDENTIALS)("HttpMcpClient with a $name credential", (kind) => {
  const scenario = (variant: IVariant): IScenario => ({
    variant,
    credential: kind.credential(),
    authHeaderName: kind.authHeaderName,
  });

  it.each(EVERY_VARIANT)(
    "sends it only as a header on every request over $name",
    async (variant) => {
      const { server, result } = await listTools(scenario(variant));

      expect(result).toMatchObject({ outcome: "listed" });
      expect(server.requests.length).toBeGreaterThan(3);
      for (const { url, headers, body } of server.requests) {
        expect(headers[kind.header]).toBe(kind.value);
        for (const value of kind.hidden) {
          expect(url).not.toContain(value);
          expect(JSON.stringify(body)).not.toContain(value);
        }
      }
    },
  );

  it.each([
    { name: "a success", behaviour: undefined, outcome: "listed" },
    { name: "a failure", behaviour: FakeMcpBehaviours.RPC_ERROR, outcome: "failed" },
  ])("writes nothing and keeps it out of the result on $name", async ({ behaviour, outcome }) => {
    for (const variant of [JSON_ANSWERS, SSE]) {
      const { list } = await prepare({
        ...scenario(variant),
        ...(behaviour === undefined ? {} : { behaviour }),
      });
      const output = watchOutput();

      const result = await list();

      for (const spy of output) expect(spy).not.toHaveBeenCalled();
      vi.restoreAllMocks();
      expect(result.outcome).toBe(outcome);
      const printed = inspect(result, { depth: null, showHidden: true });
      for (const value of kind.hidden) expect(printed).not.toContain(value);
    }
  });
});
