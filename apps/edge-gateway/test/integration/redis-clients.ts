import { createServer, type AddressInfo, type Socket } from "node:net";
import type { Redis } from "ioredis";
import { createRedisClient } from "../../src/infrastructure/services/redis/redis-client.ts";

export interface ISilentServer {
  readonly url: string;
  stop(): Promise<void>;
}

/** A connected client for a testkit URL, which carries the login. */
export async function clientFor(testUrl: string): Promise<Redis> {
  const { username, password, host } = new URL(testUrl);
  const client = createRedisClient({
    url: `redis://${host}`,
    username,
    password,
    commandTimeoutMs: 5_000,
  });
  await client.connect();
  return client;
}

/** Accepts TCP connections and never answers. */
export async function startSilentServer(): Promise<ISilentServer> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => sockets.push(socket));
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `redis://127.0.0.1:${String(port)}`,
    async stop(): Promise<void> {
      sockets.forEach((socket) => socket.destroy());
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
