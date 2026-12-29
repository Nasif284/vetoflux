import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TcpForwarder } from "./tcp-forwarder.ts";

const LOOPBACK = "127.0.0.1";

function open(port: number, host = LOOPBACK): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port }, () => {
      resolve(socket);
    });
    socket.on("error", reject);
  });
}

function send(socket: Socket, message: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let reply = "";
    const onData = (chunk: Buffer): void => {
      reply += chunk.toString("utf8");
      if (reply.length >= message.length) {
        socket.off("data", onData);
        resolve(reply);
      }
    };
    socket.on("data", onData);
    socket.once("close", () => {
      reject(new Error("closed before the echo arrived"));
    });
    socket.write(message);
  });
}

function closed(socket: Socket): Promise<void> {
  return new Promise((resolve) => {
    socket.once("close", () => {
      resolve();
    });
  });
}

describe("TcpForwarder", () => {
  const upstreamSockets = new Set<Socket>();
  const clients: Socket[] = [];
  let echo: Server;
  let forwarder: TcpForwarder;

  async function client(): Promise<Socket> {
    const socket = await open(forwarder.port);
    clients.push(socket);
    return socket;
  }

  beforeEach(async () => {
    echo = createServer((socket) => {
      upstreamSockets.add(socket);
      socket.on("error", () => socket.destroy());
      socket.pipe(socket);
    });
    await new Promise<void>((resolve) => {
      echo.listen(0, LOOPBACK, resolve);
    });
    forwarder = await TcpForwarder.open();
    forwarder.forwardTo(LOOPBACK, (echo.address() as AddressInfo).port);
  });

  afterEach(async () => {
    for (const socket of [...clients.splice(0), ...upstreamSockets]) {
      socket.destroy();
    }
    upstreamSockets.clear();
    await forwarder.close();
    await new Promise((resolve) => echo.close(resolve));
  });

  it("passes bytes to the target and back", async () => {
    expect(await send(await client(), "hello")).toBe("hello");
  });

  it("listens on 127.0.0.1 only", async () => {
    // Linux answers on all of 127/8, so a listener bound to every address would accept this.
    await expect(open(forwarder.port, "127.0.0.2")).rejects.toThrow(/ECONNREFUSED/);
  });

  it("gives every forwarder its own port", async () => {
    const other = await TcpForwarder.open();

    expect(forwarder.port).toBeGreaterThan(0);
    expect(other.port).not.toBe(forwarder.port);
    await other.close();
  });

  it("disconnect destroys open connections", async () => {
    const socket = await client();
    await send(socket, "hello");
    const gone = closed(socket);

    await forwarder.disconnect();

    await expect(gone).resolves.toBeUndefined();
  });

  it("disconnect refuses new connections", async () => {
    await forwarder.disconnect();

    await expect(client()).rejects.toThrow(/ECONNREFUSED/);
  });

  it("reconnect listens on the same port again and forwards", async () => {
    const port = forwarder.port;
    await forwarder.disconnect();

    await forwarder.reconnect();

    expect(forwarder.port).toBe(port);
    expect(await send(await client(), "again")).toBe("again");
  });

  it("close destroys open connections and refuses new ones", async () => {
    const socket = await client();
    await send(socket, "hello");
    const gone = closed(socket);

    await forwarder.close();

    await expect(gone).resolves.toBeUndefined();
    await expect(client()).rejects.toThrow(/ECONNREFUSED/);
  });

  it("close is idempotent, also after disconnect", async () => {
    await forwarder.disconnect();

    await forwarder.close();

    await expect(forwarder.close()).resolves.toBeUndefined();
  });
});
