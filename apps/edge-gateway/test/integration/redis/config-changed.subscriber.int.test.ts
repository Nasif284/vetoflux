import { createLogger } from "@vetoflux/logger";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRedisClient } from "../../../src/infrastructure/services/redis/redis-client.ts";
import { ConfigChangedSubscriber } from "../../../src/interface/redis/config-changed.subscriber.ts";
import { WORKSPACE_ID } from "../../builders/workspace-config.builder.ts";
import { FakeRefreshWorkspaceConfig } from "../../fakes/use-cases/fake-refresh-workspace-config.ts";
import { clientFor } from "../redis-clients.ts";

const CHANNEL = "cfg:v1:changed";
const WAIT = { timeout: 10_000, interval: 50 };

describe("ConfigChangedSubscriber on Redis", () => {
  let redis: IStartedRedis;
  let admin: Redis;
  let connection: Redis;
  let refresh: FakeRefreshWorkspaceConfig;
  let subscriber: ConfigChangedSubscriber;

  beforeAll(async () => {
    redis = await startRedis();
    admin = await clientFor(redis.adminUrl);
  });

  beforeEach(async () => {
    const { username, password, host } = new URL(redis.s1GatewayUrl);
    const url = `redis://${host}`;
    connection = createRedisClient({ url, username, password, commandTimeoutMs: 5_000 });
    refresh = new FakeRefreshWorkspaceConfig();
    const logger = createLogger({ service: "edge-gateway", level: "fatal" });
    subscriber = new ConfigChangedSubscriber({ connection, refresh, logger });
    subscriber.start();
    await connection.connect();
    await vi.waitFor(subscribed, WAIT);
  });

  afterEach(() => {
    subscriber.stop();
    connection.disconnect();
  });

  afterAll(async () => {
    admin.disconnect();
    await redis.stop();
  });

  async function subscribed(): Promise<void> {
    expect(await admin.pubsub("NUMSUB", CHANNEL)).toStrictEqual([CHANNEL, 1]);
  }

  async function publish(version: string): Promise<void> {
    const message = { workspace_id: WORKSPACE_ID, config_version: version };
    await admin.publish(CHANNEL, JSON.stringify(message));
  }

  function versions(): bigint[] {
    return refresh.inputs.flatMap(({ minVersion }) => (minVersion ? [minVersion.value] : []));
  }

  it("asks for the published version", async () => {
    await publish("8");

    await vi.waitFor(() => {
      expect(versions()).toStrictEqual([8n]);
    }, WAIT);
  });

  it("subscribes again after the connection is cut", async () => {
    await admin.call("CLIENT", "KILL", "TYPE", "pubsub");
    await vi.waitFor(async () => {
      await subscribed();
      expect(connection.status).toBe("ready");
    }, WAIT);

    await publish("9");

    await vi.waitFor(() => {
      expect(versions()).toStrictEqual([9n]);
    }, WAIT);
  });
});
