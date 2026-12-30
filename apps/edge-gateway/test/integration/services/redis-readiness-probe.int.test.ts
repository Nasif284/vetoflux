import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RedisReadinessProbe } from "../../../src/infrastructure/services/redis/redis-readiness-probe.ts";
import { clientFor } from "../redis-clients.ts";

const CHANGED_CHANNEL = "cfg:v1:changed";

describe("RedisReadinessProbe", () => {
  let redis: IStartedRedis;
  let commands: Redis;
  let subscriber: Redis;
  let probe: RedisReadinessProbe;

  beforeAll(async () => {
    redis = await startRedis();
  });

  beforeEach(async () => {
    commands = await clientFor(redis.s1GatewayUrl);
    subscriber = await clientFor(redis.s1GatewayUrl);
    probe = new RedisReadinessProbe({ commands, subscriber });
  });

  afterEach(() => {
    commands.disconnect();
    subscriber.disconnect();
  });

  afterAll(async () => {
    await redis.stop();
  });

  it("pings while Redis answers and rejects once the connection is cut", async () => {
    await expect(probe.pingRedis()).resolves.toBeUndefined();

    commands.disconnect();

    await expect(probe.pingRedis()).rejects.toThrow();
  });

  it("is subscribed only between subscribing and losing the connection", async () => {
    expect(probe.isSubscribed()).toBe(false);

    await subscriber.subscribe(CHANGED_CHANNEL);
    expect(probe.isSubscribed()).toBe(true);

    subscriber.disconnect();
    await expect.poll(() => probe.isSubscribed()).toBe(false);
  });
});
