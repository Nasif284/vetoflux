import { ErrorCodes } from "@vetoflux/errors";
import { createTestCertificate, type ITestCertificate } from "@vetoflux/testkit/mcp";
import type { LookupAddress } from "node:dns";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { inspect } from "node:util";
import { gzipSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../../src/modules/upstreams/domain/enums/upstream-sync-failure.enum.ts";
import { isPublicAddress } from "../../../../src/modules/upstreams/domain/services/address-classifier.ts";
import { AuthHeaderName } from "../../../../src/modules/upstreams/domain/value-objects/auth-header-name.value-object.ts";
import { UpstreamBaseUrl } from "../../../../src/modules/upstreams/domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamCredential } from "../../../../src/modules/upstreams/domain/value-objects/upstream-credential.value-object.ts";
import {
  GuardedHttpsTransport,
  type IGuardedOperation,
  type IGuardedRequest,
  type IGuardedResponse,
  type ITransportLimits,
} from "../../../../src/modules/upstreams/infrastructure/services/http/guarded-https-transport.ts";
import type {
  AddressPolicy,
  ResolveHost,
} from "../../../../src/modules/upstreams/infrastructure/services/http/pinned-lookup.ts";
import { UpstreamRequestError } from "../../../../src/modules/upstreams/infrastructure/services/http/upstream-request-error.ts";
import { FakeHttpsServer, type FakeHttpsHandler } from "./fake-https-server.ts";

const DEFAULT_LIMITS: ITransportLimits = {
  connectMs: 2000,
  operationMs: 5000,
  maxResponseBytes: 4 * 1024 * 1024,
};
const SMALL_LIMIT = 1024;

const SECRET = "made-up-secret-for-tests-0001";
const USERNAME = "made-up-user";
const PASSWORD = "made-up-password-0002";
const BASIC_VALUE = Buffer.from(`${USERNAME}:${PASSWORD}`).toString("base64");

const allowFakeServer: AddressPolicy = (ip) => ip === "127.0.0.1";

let trusted: ITestCertificate;
let originalCertificates: string[];
const openOperations: IGuardedOperation[] = [];
const closers: (() => Promise<void>)[] = [];

beforeAll(() => {
  trusted = createTestCertificate(["mcp.test", "*.mcp.test"]);
  originalCertificates = getCACertificates("default");
  // Security: the transport has no CA option, so the test trusts its certificate process-wide.
  setDefaultCACertificates([...originalCertificates, trusted.cert]);
});

afterAll(() => {
  setDefaultCACertificates(originalCertificates);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const operation of openOperations.splice(0)) operation.close();
  for (const close of closers.splice(0)) await close();
});

const answer =
  (status: number, body = "ok", headers: Record<string, string> = {}): FakeHttpsHandler =>
  (_request, response) => {
    response.writeHead(status, headers).end(body);
  };

const neverAnswer: FakeHttpsHandler = () => undefined;

const neverEndBody: FakeHttpsHandler = (_request, response) => {
  response.writeHead(200);
  response.write("partial");
};

async function startServer(
  handler: FakeHttpsHandler = answer(200),
  certificate: ITestCertificate = trusted,
): Promise<FakeHttpsServer> {
  const server = await FakeHttpsServer.start({ ...certificate, handler });
  closers.push(() => server.close());
  return server;
}

async function startSilentTcpServer(): Promise<{ server: Server; port: number }> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
  });
  return { server, port: (server.address() as AddressInfo).port };
}

// Each call takes the next answer; the last one repeats.
function fakeResolver(...answers: string[][]) {
  const hostnames: string[] = [];
  const resolveHost: ResolveHost = (hostname, _options, callback) => {
    const ips = answers[Math.min(hostnames.length, answers.length - 1)] ?? [];
    const addresses: LookupAddress[] = ips.map((address) => ({
      address,
      family: address.includes(":") ? 6 : 4,
    }));
    hostnames.push(hostname);
    process.nextTick(callback, null, addresses);
  };
  return { resolveHost, hostnames };
}

interface IOpenOptions {
  host?: string;
  resolveHost?: ResolveHost;
  isAllowedAddress?: AddressPolicy;
  limits?: Partial<ITransportLimits>;
  credential?: UpstreamCredential | null;
  authHeaderName?: string | undefined;
}

function openOperation(port: number, options: IOpenOptions = {}) {
  const resolver = fakeResolver(["127.0.0.1"]);
  const transport = new GuardedHttpsTransport({
    resolveHost: options.resolveHost ?? resolver.resolveHost,
    isAllowedAddress: options.isAllowedAddress ?? allowFakeServer,
    limits: { ...DEFAULT_LIMITS, ...options.limits },
  });
  const baseUrl = UpstreamBaseUrl.create(
    `https://${options.host ?? "mcp.test"}:${String(port)}/mcp`,
  );
  const operation = transport.open(
    {
      baseUrl,
      authHeaderName:
        options.authHeaderName === undefined ? null : AuthHeaderName.create(options.authHeaderName),
    },
    options.credential ?? null,
  );
  openOperations.push(operation);
  const get: IGuardedRequest = { method: "GET", url: new URL(baseUrl.value) };
  return { transport, operation, get, hostnames: resolver.hostnames };
}

async function readBody(response: IGuardedResponse): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function exchange(operation: IGuardedOperation, request: IGuardedRequest) {
  const response = await operation.request(request);
  return { status: response.status, headers: response.headers, body: await readBody(response) };
}

async function rejectionOf(work: Promise<unknown>): Promise<UpstreamRequestError> {
  const reason = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(reason).toBeInstanceOf(UpstreamRequestError);
  return reason as UpstreamRequestError;
}

async function expectFailure(work: Promise<unknown>, failure: UpstreamSyncFailure): Promise<void> {
  expect(await rejectionOf(work)).toMatchObject({ failure });
}

function printEverything(value: unknown): string {
  return inspect(value, { depth: null, showHidden: true });
}

describe("GuardedHttpsTransport address guard", () => {
  it.each([
    { name: "loopback", ips: ["127.0.0.1"] },
    { name: "a private network", ips: ["10.0.0.1"] },
    { name: "the cloud metadata address", ips: ["169.254.169.254"] },
    { name: "IPv6 loopback", ips: ["::1"] },
    { name: "IPv4-mapped loopback", ips: ["::ffff:127.0.0.1"] },
    { name: "a mix of public and private", ips: ["93.184.215.14", "10.0.0.1"] },
  ])("refuses a host that resolves to $name without connecting", async ({ ips }) => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      resolveHost: fakeResolver(ips).resolveHost,
      isAllowedAddress: isPublicAddress,
    });

    await expectFailure(operation.request(get), UpstreamSyncFailures.BLOCKED_ADDRESS);
    expect(server.connections).toBe(0);
  });

  it("applies the address policy to an IP-literal host, which node never looks up", async () => {
    const server = await startServer();
    const { operation, get, hostnames } = openOperation(server.port, {
      host: "93.184.215.14",
      isAllowedAddress: () => false,
      limits: { connectMs: 300 },
    });

    await expectFailure(operation.request(get), UpstreamSyncFailures.BLOCKED_ADDRESS);
    expect(hostnames).toEqual([]);
  });

  it("connects to the address it checked, resolving once for each request", async () => {
    const server = await startServer();
    const { operation, get, hostnames } = openOperation(server.port);

    await exchange(operation, get);
    expect(hostnames).toEqual(["mcp.test"]);
    await exchange(operation, get);

    expect(hostnames).toEqual(["mcp.test", "mcp.test"]);
    expect(server.connections).toBe(2);
  });

  it("checks the address again on the next request, so DNS rebinding is refused", async () => {
    const server = await startServer();
    const resolver = fakeResolver(["127.0.0.1"], ["10.0.0.1"]);
    const { operation, get } = openOperation(server.port, { resolveHost: resolver.resolveHost });

    expect((await exchange(operation, get)).status).toBe(200);

    await expectFailure(operation.request(get), UpstreamSyncFailures.BLOCKED_ADDRESS);
    expect(server.connections).toBe(1);
  });
});

describe("GuardedHttpsTransport response limits", () => {
  it.each([301, 302, 303, 307, 308])("refuses a %i redirect without following it", async (code) => {
    const server = await startServer(answer(code, "", { location: "/elsewhere" }));
    const { operation, get } = openOperation(server.port);

    await expectFailure(exchange(operation, get), UpstreamSyncFailures.REDIRECT_REFUSED);
    expect(server.requests).toHaveLength(1);
  });

  it("asks for identity encoding and refuses a compressed body", async () => {
    const server = await startServer((_request, response) => {
      response.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync("ok"));
    });
    const { operation, get } = openOperation(server.port);

    await expectFailure(exchange(operation, get), UpstreamSyncFailures.INVALID_RESPONSE);
    expect(server.requests[0]?.headers["accept-encoding"]).toBe("identity");
  });

  const declaredTooLarge = answer(200, "a".repeat(SMALL_LIMIT + 1), {
    "content-length": String(SMALL_LIMIT + 1),
  });
  const chunkedTooLarge: FakeHttpsHandler = (_request, response) => {
    response.writeHead(200);
    response.write("a".repeat(SMALL_LIMIT));
    response.end("a");
  };

  it.each([
    { name: "declared by Content-Length", handler: declaredTooLarge },
    { name: "sent in chunks without a length", handler: chunkedTooLarge },
  ])("refuses a body over the limit, $name", async ({ handler }) => {
    const server = await startServer(handler);
    const { operation, get } = openOperation(server.port, {
      limits: { maxResponseBytes: SMALL_LIMIT },
    });

    await expectFailure(exchange(operation, get), UpstreamSyncFailures.TOO_LARGE);
  });

  it("counts all bodies of one operation against the limit", async () => {
    const server = await startServer(answer(200, "a".repeat(600)));
    const { operation, get } = openOperation(server.port, {
      limits: { maxResponseBytes: SMALL_LIMIT },
    });

    expect((await exchange(operation, get)).body).toHaveLength(600);

    await expectFailure(exchange(operation, get), UpstreamSyncFailures.TOO_LARGE);
  });

  it("reads a body of exactly the limit whole", async () => {
    const server = await startServer(answer(200, "a".repeat(SMALL_LIMIT)));
    const { operation, get } = openOperation(server.port, {
      limits: { maxResponseBytes: SMALL_LIMIT },
    });

    const { body } = await exchange(operation, get);

    expect(body.toString("utf8")).toBe("a".repeat(SMALL_LIMIT));
  });
});

describe("GuardedHttpsTransport broken answers", () => {
  it("refuses an answer that is not HTTP", async () => {
    const server = await startServer((_request, response) => {
      response.socket?.end("not http at all\r\n\r\n");
    });
    const { operation, get } = openOperation(server.port);

    await expectFailure(operation.request(get), UpstreamSyncFailures.INVALID_RESPONSE);
  });

  it("refuses a 101 answer at once instead of waiting for ever", async () => {
    const server = await startServer((_request, response) => {
      response.socket?.write(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
      );
    });
    const { operation, get } = openOperation(server.port);
    const startedAt = Date.now();

    await expectFailure(operation.request(get), UpstreamSyncFailures.INVALID_RESPONSE);

    expect(Date.now() - startedAt).toBeLessThan(2000);
  });

  it("fails a body that is cut off instead of returning part of it", async () => {
    const server = await startServer((_request, response) => {
      response.writeHead(200, { "content-length": "100" });
      response.write("partial", () => response.socket?.destroy());
    });
    const { operation, get } = openOperation(server.port);

    await expectFailure(exchange(operation, get), UpstreamSyncFailures.UNREACHABLE);
  });
});

describe("GuardedHttpsTransport deadlines", () => {
  it("times out when the server never answers", async () => {
    const server = await startServer(neverAnswer);
    const { operation, get } = openOperation(server.port, { limits: { operationMs: 300 } });

    await expectFailure(operation.request(get), UpstreamSyncFailures.TIMEOUT);
  });

  it("times out while reading a body that never ends", async () => {
    const server = await startServer(neverEndBody);
    const { operation, get } = openOperation(server.port, { limits: { operationMs: 300 } });

    const response = await operation.request(get);

    await expectFailure(readBody(response), UpstreamSyncFailures.TIMEOUT);
  });

  it("times out in the middle of a stream without a length, never ending it as complete", async () => {
    const server = await startServer((_request, response) => {
      response.socket?.write("HTTP/1.1 200 OK\r\ncontent-type: text/plain\r\n\r\n");
      const timer = setInterval(() => response.socket?.write("x".repeat(700)), 2);
      response.socket?.once("close", () => {
        clearInterval(timer);
      });
    });
    const { operation, get } = openOperation(server.port, { limits: { operationMs: 300 } });

    const response = await operation.request(get);

    await expectFailure(readBody(response), UpstreamSyncFailures.TIMEOUT);
  });

  it("refuses a request made after the operation deadline", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, { limits: { operationMs: 300 } });
    await exchange(operation, get);

    await sleep(400);

    await expectFailure(operation.request(get), UpstreamSyncFailures.TIMEOUT);
    expect(server.requests).toHaveLength(1);
  });

  it("times out a TLS handshake after connectMs, long before the operation deadline", async () => {
    const { port } = await startSilentTcpServer();
    const { operation, get } = openOperation(port, { limits: { connectMs: 200 } });
    const startedAt = Date.now();

    await expectFailure(operation.request(get), UpstreamSyncFailures.TIMEOUT);

    expect(Date.now() - startedAt).toBeLessThan(2000);
  });

  it("times out when the resolver never answers", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      resolveHost: () => undefined,
      limits: { connectMs: 200 },
    });

    await expectFailure(operation.request(get), UpstreamSyncFailures.TIMEOUT);
  });

  it("does not apply the connect deadline to a slow answer", async () => {
    const server = await startServer((_request, response) => {
      setTimeout(() => response.writeHead(200).end("late"), 800);
    });
    const { operation, get } = openOperation(server.port, { limits: { connectMs: 500 } });

    const { body } = await exchange(operation, get);

    expect(body.toString("utf8")).toBe("late");
  });
});

describe("GuardedHttpsTransport TLS and reachability", () => {
  it("fails TLS when the certificate does not name the host", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, { host: "other.test" });

    await expectFailure(operation.request(get), UpstreamSyncFailures.TLS_FAILED);
    expect(server.requests).toEqual([]);
  });

  it.each([
    { name: "by default", rejectUnauthorized: undefined },
    { name: "even with NODE_TLS_REJECT_UNAUTHORIZED=0", rejectUnauthorized: "0" },
  ])("refuses an untrusted certificate $name", async ({ rejectUnauthorized }) => {
    if (rejectUnauthorized !== undefined) {
      vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", rejectUnauthorized);
    }
    const server = await startServer(answer(200), createTestCertificate(["mcp.test"]));
    const { operation, get } = openOperation(server.port);

    await expectFailure(operation.request(get), UpstreamSyncFailures.TLS_FAILED);
    expect(server.requests).toEqual([]);
  });

  it("reports unreachable when the connection is refused", async () => {
    const { server, port } = await startSilentTcpServer();
    await new Promise((resolve) => server.close(resolve));
    const { operation, get } = openOperation(port);

    await expectFailure(operation.request(get), UpstreamSyncFailures.UNREACHABLE);
  });
});

describe("GuardedHttpsTransport origin", () => {
  it.each([
    { name: "another host", url: (port: number) => `https://other.mcp.test:${String(port)}/mcp` },
    { name: "another port", url: (port: number) => `https://mcp.test:${String(port + 1)}/mcp` },
    { name: "plain http", url: (port: number) => `http://mcp.test:${String(port)}/mcp` },
    { name: "a blob", url: (port: number) => `blob:https://mcp.test:${String(port)}/mcp` },
  ])("refuses a request to $name than the base URL", async ({ url }) => {
    const server = await startServer();
    const { operation, hostnames } = openOperation(server.port);

    await expectFailure(
      operation.request({ method: "GET", url: new URL(url(server.port)) }),
      UpstreamSyncFailures.INVALID_RESPONSE,
    );
    expect(server.connections).toBe(0);
    expect(hostnames).toEqual([]);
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

describe("GuardedHttpsTransport credential", () => {
  it.each(CREDENTIALS)("sends a $name credential as $header only", async (kind) => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      credential: kind.credential(),
      authHeaderName: kind.authHeaderName,
    });

    await exchange(operation, get);

    const headers = server.requests[0]?.headers ?? {};
    expect(headers[kind.header]).toBe(kind.value);
    const carrying = Object.keys(headers).filter((name) =>
      ["authorization", "x-api-key"].includes(name),
    );
    expect(carrying).toEqual([kind.header]);
  });

  it("sends no authorization header without a credential", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port);

    await exchange(operation, get);

    expect(server.requests[0]?.headers).not.toHaveProperty("authorization");
  });

  it.each(CREDENTIALS)("does not let caller headers replace a $name credential", async (kind) => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      credential: kind.credential(),
      authHeaderName: kind.authHeaderName,
    });

    await exchange(operation, { ...get, headers: { [kind.header.toUpperCase()]: "other" } });

    expect(server.requests[0]?.headers[kind.header]).toBe(kind.value);
  });

  it("refuses to open a call for a custom-header credential without a header name", async () => {
    const server = await startServer();

    expect(() =>
      openOperation(server.port, { credential: UpstreamCredential.header(SECRET) }),
    ).toThrow(expect.objectContaining({ code: ErrorCodes.INTERNAL }));
    expect(server.connections).toBe(0);
  });

  describe.each(CREDENTIALS)("$name secrecy", (kind) => {
    it.each([
      {
        name: "a redirect",
        handler: answer(302, "", { location: "/elsewhere" }),
        failure: UpstreamSyncFailures.REDIRECT_REFUSED,
      },
      { name: "a timeout", handler: neverAnswer, failure: UpstreamSyncFailures.TIMEOUT },
    ])("keeps it out of the error and the objects after $name", async ({ handler, failure }) => {
      const server = await startServer(handler);
      const { transport, operation, get } = openOperation(server.port, {
        credential: kind.credential(),
        authHeaderName: kind.authHeaderName,
        limits: { operationMs: 500 },
      });

      const error = await rejectionOf(exchange(operation, get));

      expect(error.failure).toBe(failure);
      expect(error.cause).toBeUndefined();
      expect(server.requests[0]?.headers[kind.header]).toBe(kind.value);
      const printed = [error.message, ...[error, operation, transport].map(printEverything)];
      for (const value of kind.hidden) {
        expect(printed.join("\n")).not.toContain(value);
      }
    });
  });
});

describe("GuardedHttpsTransport requests and responses", () => {
  it("sends its own user agent and no cookie or Vetoflux header", async () => {
    const server = await startServer(answer(200, "ok", { "set-cookie": "session=abc; Path=/" }));
    const { operation, get } = openOperation(server.port);

    await exchange(operation, get);
    await exchange(operation, get);

    expect(server.requests).toHaveLength(2);
    for (const { headers } of server.requests) {
      expect(headers["user-agent"]).toBe("vetoflux-sync/1");
      expect(headers).not.toHaveProperty("cookie");
      expect(Object.keys(headers).filter((name) => /^x-(vetoflux|vf)-/.test(name))).toEqual([]);
    }
  });

  it("sends a POST body with its length in bytes", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port);
    const body = JSON.stringify({ name: "caf\u00e9" });

    await exchange(operation, { ...get, method: "POST", body });

    expect(server.requests[0]).toMatchObject({ method: "POST", url: "/mcp", body });
    expect(server.requests[0]?.headers["content-length"]).toBe(String(Buffer.byteLength(body)));
  });

  it.each([200, 401, 500])("returns a %i answer with its headers and body", async (status) => {
    const server = await startServer(answer(status, "answer", { "mcp-session-id": "session-1" }));
    const { operation, get } = openOperation(server.port);

    const response = await exchange(operation, get);

    expect(response.status).toBe(status);
    expect(response.headers["mcp-session-id"]).toBe("session-1");
    expect(response.body.toString("utf8")).toBe("answer");
  });
});

describe("GuardedHttpsTransport close", () => {
  it("stops an open body read and never connects again", async () => {
    const server = await startServer(neverEndBody);
    const { operation, get } = openOperation(server.port);
    const response = await operation.request(get);
    const reading = rejectionOf(readBody(response));

    operation.close();

    await reading;
    await rejectionOf(operation.request(get));
    expect(server.connections).toBe(1);
  });
});
