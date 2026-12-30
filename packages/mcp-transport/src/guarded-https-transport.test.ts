import { createTestCertificate } from "@vetoflux/testkit/mcp";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { inspect } from "node:util";
import { gzipSync } from "node:zlib";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  answer,
  createHttpsFixture,
  exchange,
  expectFailure,
  fakeResolver,
  neverAnswer,
  neverEndBody,
  readBody,
  rejectionOf,
  type FakeHttpsHandler,
} from "../test/https-fixtures.ts";
import { isPublicAddress } from "./address-classifier.ts";
import { TransportFailures } from "./transport-failure.ts";

const SMALL_LIMIT = 1024;
const SECRET = "made-up-secret-for-tests-0001";

const fixture = createHttpsFixture();
const { startServer, openOperation } = fixture;

afterEach(() => fixture.closeAll());
afterAll(() => {
  fixture.restoreCertificates();
});

async function startSilentTcpServer(): Promise<number> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  fixture.closers.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  return (server.address() as AddressInfo).port;
}

describe("GuardedHttpsTransport address guard", () => {
  it.each([
    { name: "loopback", ips: ["127.0.0.1"] },
    { name: "the cloud metadata address", ips: ["169.254.169.254"] },
    { name: "a mix of public and private", ips: ["93.184.215.14", "10.0.0.1"] },
  ])("refuses a host that resolves to $name without connecting", async ({ ips }) => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      resolveHost: fakeResolver(ips).resolveHost,
      isAllowedAddress: isPublicAddress,
    });

    await expectFailure(operation.request(get), TransportFailures.BLOCKED_ADDRESS);
    expect(server.connections).toBe(0);
  });

  it("applies the address policy to an IP literal, which node never looks up", async () => {
    const server = await startServer();
    const { operation, get, hostnames } = openOperation(server.port, {
      host: "127.0.0.1",
      isAllowedAddress: isPublicAddress,
    });

    await expectFailure(operation.request(get), TransportFailures.BLOCKED_ADDRESS);
    expect(server.connections).toBe(0);
    expect(hostnames).toEqual([]);
  });

  it.each([
    { name: "another host", url: (port: number) => `https://other.mcp.test:${String(port)}/mcp` },
    { name: "another port", url: (port: number) => `https://mcp.test:${String(port + 1)}/mcp` },
    { name: "plain http", url: (port: number) => `http://mcp.test:${String(port)}/mcp` },
    { name: "a blob URL", url: (port: number) => `blob:https://mcp.test:${String(port)}/mcp` },
  ])("never connects to $name", async ({ url }) => {
    const server = await startServer();
    const { operation, hostnames } = openOperation(server.port);

    await expectFailure(
      operation.request({ method: "GET", url: new URL(url(server.port)) }),
      TransportFailures.INVALID_RESPONSE,
    );
    expect(server.connections).toBe(0);
    expect(hostnames).toEqual([]);
  });
});

describe("GuardedHttpsTransport response rules", () => {
  it("refuses a redirect without following it", async () => {
    const server = await startServer(answer(302, "", { location: "/elsewhere" }));
    const { operation, get } = openOperation(server.port);

    await expectFailure(exchange(operation, get), TransportFailures.REDIRECT_REFUSED);
    expect(server.requests).toHaveLength(1);
  });

  it("refuses an untrusted certificate", async () => {
    const server = await startServer(answer(200), createTestCertificate(["mcp.test"]));
    const { operation, get } = openOperation(server.port);

    await expectFailure(operation.request(get), TransportFailures.TLS_FAILED);
    expect(server.requests).toEqual([]);
  });

  const declaredTooLarge = answer(200, "a".repeat(SMALL_LIMIT + 1), {
    "content-length": String(SMALL_LIMIT + 1),
  });
  const streamedTooLarge: FakeHttpsHandler = (_request, response) => {
    response.writeHead(200);
    response.write("a".repeat(SMALL_LIMIT));
    response.end("a");
  };

  it.each([
    { name: "declared by Content-Length", handler: declaredTooLarge },
    { name: "streamed without a length", handler: streamedTooLarge },
  ])("refuses a body over the limit, $name", async ({ handler }) => {
    const server = await startServer(handler);
    const { operation, get } = openOperation(server.port, {
      limits: { maxResponseBytes: SMALL_LIMIT },
    });

    await expectFailure(exchange(operation, get), TransportFailures.TOO_LARGE);
  });

  it("asks for identity encoding and refuses a compressed body", async () => {
    const server = await startServer((_request, response) => {
      response.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync("ok"));
    });
    const { operation, get } = openOperation(server.port);

    await expectFailure(exchange(operation, get), TransportFailures.INVALID_RESPONSE);
    expect(server.requests[0]?.headers["accept-encoding"]).toBe("identity");
  });
});

describe("GuardedHttpsTransport deadlines", () => {
  it("times out a TLS handshake after connectMs", async () => {
    const port = await startSilentTcpServer();
    const { operation, get } = openOperation(port, { limits: { connectMs: 200 } });
    const startedAt = Date.now();

    await expectFailure(operation.request(get), TransportFailures.TIMEOUT);

    expect(Date.now() - startedAt).toBeLessThan(1500);
  });

  it("times out at the operation deadline when the server never answers", async () => {
    const server = await startServer(neverAnswer);
    const { operation, get } = openOperation(server.port, { limits: { operationMs: 300 } });

    await expectFailure(operation.request(get), TransportFailures.TIMEOUT);
  });

  it("times out at the operation deadline in the middle of a body", async () => {
    const server = await startServer(neverEndBody);
    const { operation, get } = openOperation(server.port, { limits: { operationMs: 300 } });

    const response = await operation.request(get);

    await expectFailure(readBody(response), TransportFailures.TIMEOUT);
  });
});

describe("GuardedHttpsTransport credential", () => {
  it("is not replaced by a caller header of the same name", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      credentialHeaders: { authorization: `Bearer ${SECRET}` },
    });

    await exchange(operation, { ...get, headers: { Authorization: "other" } });

    expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${SECRET}`);
  });

  it("is never sent after close()", async () => {
    const server = await startServer();
    const { operation, get } = openOperation(server.port, {
      credentialHeaders: { authorization: `Bearer ${SECRET}` },
    });
    await exchange(operation, get);

    operation.close();

    await rejectionOf(operation.request(get));
    expect(server.connections).toBe(1);
    expect(server.requests).toHaveLength(1);
  });

  it.each([
    {
      name: "a redirect",
      handler: answer(302, "", { location: "/elsewhere" }),
      failure: TransportFailures.REDIRECT_REFUSED,
    },
    { name: "a timeout", handler: neverAnswer, failure: TransportFailures.TIMEOUT },
  ])("leaves only the category in the error after $name", async ({ handler, failure }) => {
    const server = await startServer(handler);
    const { operation, get } = openOperation(server.port, {
      credentialHeaders: { authorization: `Bearer ${SECRET}` },
      limits: { operationMs: 300 },
    });

    const error = await rejectionOf(exchange(operation, get));

    expect(error.failure).toBe(failure);
    expect(error.message).toBe(`The upstream request failed: ${failure}.`);
    expect(error.cause).toBeUndefined();
    expect(inspect(error, { depth: null, showHidden: true })).not.toContain(SECRET);
  });
});
