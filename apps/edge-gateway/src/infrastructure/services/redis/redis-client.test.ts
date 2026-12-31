import { describe, expect, it } from "vitest";
import { createRedisClient } from "./redis-client.ts";

function optionsFor(url: string) {
  const client = createRedisClient({ url, username: "u", password: "p", commandTimeoutMs: 500 });
  expect(client.status).toBe("wait");
  return client.options;
}

describe("createRedisClient", () => {
  it("fails commands at once while Redis is down, and never sends one twice", () => {
    expect(optionsFor("redis://localhost")).toMatchObject({
      enableOfflineQueue: false,
      autoResendUnfulfilledCommands: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 500,
      connectTimeout: 500,
    });
  });

  it("uses TLS with certificate checks for rediss", () => {
    expect(optionsFor("rediss://redis.example.test").tls).toStrictEqual({});
  });

  it("uses no TLS for redis", () => {
    expect(optionsFor("redis://localhost").tls).toBeUndefined();
  });

  it.each([
    ["redis://localhost", "localhost", 6379],
    ["redis://127.0.0.1:6380", "127.0.0.1", 6380],
    ["redis://[::1]:6381", "::1", 6381],
  ])("reads the host and port of %s", (url, host, port) => {
    expect(optionsFor(url)).toMatchObject({ host, port });
  });

  it("keeps reconnecting, at most 2 seconds apart", () => {
    const { retryStrategy } = optionsFor("redis://localhost");

    expect(retryStrategy?.(1)).toBe(200);
    expect(retryStrategy?.(1_000)).toBe(2_000);
  });
});
