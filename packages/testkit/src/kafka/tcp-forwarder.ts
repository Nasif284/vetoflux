import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";

const LOOPBACK = "127.0.0.1";

/** A local port known before its target is, and an outage on demand: disconnect and reconnect. */
export class TcpForwarder {
  readonly port: number;
  readonly #sockets = new Set<Socket>();
  #server: Server | null;
  #target: { host: string; port: number } | null = null;

  private constructor(server: Server, port: number) {
    this.port = port;
    this.#server = this.#attach(server);
  }

  static async open(): Promise<TcpForwarder> {
    const server = await listen(0);
    return new TcpForwarder(server, (server.address() as AddressInfo).port);
  }

  forwardTo(host: string, port: number): void {
    this.#target = { host, port };
  }

  async disconnect(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    if (server === null) {
      return;
    }
    const closed = new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
    for (const socket of this.#sockets) {
      socket.destroy();
    }
    await closed;
  }

  async reconnect(): Promise<void> {
    this.#server ??= this.#attach(await listen(this.port));
  }

  close(): Promise<void> {
    return this.disconnect();
  }

  #attach(server: Server): Server {
    return server.on("connection", (client) => {
      this.#forward(client);
    });
  }

  #forward(client: Socket): void {
    if (this.#target === null) {
      client.destroy();
      return;
    }
    const upstream = connect(this.#target);
    this.#pair(client, upstream);
    this.#pair(upstream, client);
    client.pipe(upstream);
    upstream.pipe(client);
  }

  #pair(socket: Socket, other: Socket): void {
    this.#sockets.add(socket);
    // An error is always followed by "close", which ends the other side too.
    socket.on("error", () => undefined);
    socket.on("close", () => {
      this.#sockets.delete(socket);
      other.destroy();
    });
  }
}

function listen(port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(port, LOOPBACK, () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}
