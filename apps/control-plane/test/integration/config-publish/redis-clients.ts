import type { Redis } from "ioredis";
import { createRedisClient } from "../../../src/modules/config-publish/infrastructure/services/redis/redis-client.ts";

/** A connected client for a testkit URL, which carries the login. */
export async function clientFor(testUrl: string): Promise<Redis> {
  const { username, password, host } = new URL(testUrl);
  const client = createRedisClient({
    url: `redis://${host}`,
    username,
    password,
    commandTimeoutMs: 5_000,
  });
  await new Promise<void>((resolve, reject) => {
    client.once("ready", resolve);
    client.once("error", reject);
  });
  return client;
}
