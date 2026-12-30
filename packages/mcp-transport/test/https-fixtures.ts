import { createTestCertificate, type ITestCertificate } from "@vetoflux/testkit/mcp";
import type { LookupAddress } from "node:dns";
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { expect } from "vitest";
import {
  GuardedHttpsTransport,
  type IGuardedOperation,
  type IGuardedRequest,
  type IGuardedResponse,
  type ITransportLimits,
} from "../src/guarded-https-transport.ts";
import type { AddressPolicy, ResolveHost } from "../src/pinned-lookup.ts";
import type { TransportFailure } from "../src/transport-failure.ts";
import { UpstreamRequestError } from "../src/upstream-request-error.ts";

export type FakeHttpsHandler = (request: IncomingMessage, response: ServerResponse) => void;

export class FakeHttpsServer {
  readonly #server: Server;
  readonly #sockets = new Set<Socket>();
  readonly requests: { headers: IncomingHttpHeaders }[] = [];
  /** Raw TCP connections, counted before any TLS handshake. */
  connections = 0;

  private constructor(certificate: ITestCertificate, handler: FakeHttpsHandler) {
    this.#server = createServer(certificate, (request, response) => {
      request.resume();
      request.on("end", () => {
        this.requests.push({ headers: request.headers });
        handler(request, response);
      });
    });
    this.#server.on("connection", (socket: Socket) => {
      this.connections += 1;
      this.#sockets.add(socket);
      socket.on("close", () => this.#sockets.delete(socket));
    });
  }

  static async start(
    certificate: ITestCertificate,
    handler: FakeHttpsHandler,
  ): Promise<FakeHttpsServer> {
    const server = new FakeHttpsServer(certificate, handler);
    await new Promise<void>((resolve) => server.#server.listen(0, "127.0.0.1", resolve));
    return server;
  }

  get port(): number {
    return (this.#server.address() as AddressInfo).port;
  }

  get openConnections(): number {
    return this.#sockets.size;
  }

  async close(): Promise<void> {
    for (const socket of this.#sockets) socket.destroy();
    await new Promise<void>((resolve) =>
      this.#server.close(() => {
        resolve();
      }),
    );
  }
}

export const answer =
  (status: number, body = "ok", headers: Record<string, string> = {}): FakeHttpsHandler =>
  (_request, response) => {
    response.writeHead(status, headers).end(body);
  };

export const neverAnswer: FakeHttpsHandler = () => undefined;

export const neverEndBody: FakeHttpsHandler = (_request, response) => {
  response.writeHead(200);
  response.write("partial");
};

export const allowFakeServer: AddressPolicy = (ip) => ip === "127.0.0.1";

export function fakeResolver(ips: string[], delayMs = 0) {
  const hostnames: string[] = [];
  const resolveHost: ResolveHost = (hostname, _options, callback) => {
    hostnames.push(hostname);
    const addresses: LookupAddress[] = ips.map((address) => ({
      address,
      family: address.includes(":") ? 6 : 4,
    }));
    setTimeout(callback, delayMs, null, addresses);
  };
  return { resolveHost, hostnames };
}

export interface IOpenOptions {
  host?: string;
  resolveHost?: ResolveHost;
  isAllowedAddress?: AddressPolicy;
  limits?: Partial<ITransportLimits>;
  credentialHeaders?: Record<string, string>;
  signal?: AbortSignal;
  userAgent?: string;
}

/** Trusts one test certificate process-wide, and closes what each test opened. */
export function createHttpsFixture() {
  const trusted = createTestCertificate(["mcp.test", "*.mcp.test"]);
  const originalCertificates = getCACertificates("default");
  const operations: IGuardedOperation[] = [];
  const closers: (() => Promise<void>)[] = [];
  // Security: the transport has no CA option, so the test trusts its certificate process-wide.
  setDefaultCACertificates([...originalCertificates, trusted.cert]);

  return {
    closers,

    startServer: async (
      handler: FakeHttpsHandler = answer(200),
      certificate: ITestCertificate = trusted,
    ): Promise<FakeHttpsServer> => {
      const server = await FakeHttpsServer.start(certificate, handler);
      closers.push(() => server.close());
      return server;
    },

    openOperation: (port: number, options: IOpenOptions = {}) => {
      const resolver = fakeResolver(["127.0.0.1"]);
      const transport = new GuardedHttpsTransport({
        resolveHost: options.resolveHost ?? resolver.resolveHost,
        isAllowedAddress: options.isAllowedAddress ?? allowFakeServer,
        limits: {
          connectMs: 2000,
          operationMs: 2000,
          maxResponseBytes: 4 * 1024 * 1024,
          ...options.limits,
        },
        userAgent: options.userAgent ?? "test-agent/1",
      });
      const url = new URL(`https://${options.host ?? "mcp.test"}:${String(port)}/mcp`);
      const operation = transport.open({
        origin: url.origin,
        credentialHeaders: options.credentialHeaders ?? {},
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
      operations.push(operation);
      const get: IGuardedRequest = { method: "GET", url };
      return { operation, get, hostnames: resolver.hostnames };
    },

    async closeAll(): Promise<void> {
      for (const operation of operations.splice(0)) operation.close();
      for (const close of closers.splice(0)) await close();
    },

    restoreCertificates(): void {
      setDefaultCACertificates(originalCertificates);
    },
  };
}

export async function readBody(response: IGuardedResponse): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export async function exchange(operation: IGuardedOperation, request: IGuardedRequest) {
  const response = await operation.request(request);
  return { status: response.status, body: await readBody(response) };
}

export async function rejectionOf(work: Promise<unknown>): Promise<UpstreamRequestError> {
  const reason = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(reason).toBeInstanceOf(UpstreamRequestError);
  return reason as UpstreamRequestError;
}

export async function expectFailure(
  work: Promise<unknown>,
  failure: TransportFailure,
): Promise<void> {
  expect(await rejectionOf(work)).toMatchObject({ failure });
}
