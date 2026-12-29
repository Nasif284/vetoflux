import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo, Socket } from "node:net";

export interface IReceivedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

export type FakeHttpsHandler = (request: IncomingMessage, response: ServerResponse) => void;

export interface IFakeHttpsServerOptions {
  key: string;
  cert: string;
  handler: FakeHttpsHandler;
}

export class FakeHttpsServer {
  readonly #server: Server;
  readonly #sockets = new Set<Socket>();
  readonly requests: IReceivedRequest[] = [];
  /** Raw TCP connections, counted before any TLS handshake. */
  connections = 0;

  private constructor(options: IFakeHttpsServerOptions) {
    this.#server = createServer({ key: options.key, cert: options.cert }, (request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        this.requests.push({
          method: request.method ?? "",
          url: request.url ?? "",
          headers: request.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
        options.handler(request, response);
      });
    });
    this.#server.on("connection", (socket: Socket) => {
      this.connections += 1;
      this.#sockets.add(socket);
      socket.on("close", () => this.#sockets.delete(socket));
    });
  }

  static async start(options: IFakeHttpsServerOptions): Promise<FakeHttpsServer> {
    const server = new FakeHttpsServer(options);
    await new Promise<void>((resolve) => server.#server.listen(0, "127.0.0.1", resolve));
    return server;
  }

  get port(): number {
    return (this.#server.address() as AddressInfo).port;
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
