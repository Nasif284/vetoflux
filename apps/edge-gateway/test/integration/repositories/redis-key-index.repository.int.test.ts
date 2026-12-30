import { inspect } from "node:util";
import { ErrorCodes } from "@vetoflux/errors";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RedisKeyIndexRepository } from "../../../src/infrastructure/repositories/redis-key-index.repository.ts";
import { createRedisClient } from "../../../src/infrastructure/services/redis/redis-client.ts";
import { AGENT_ID, WORKSPACE_ID, fakeHash } from "../../builders/workspace-config.builder.ts";
import { clientFor, startSilentServer } from "../redis-clients.ts";

const KEY_HASH = fakeHash(0xab);
const KEY_HASH_HEX = Buffer.from(KEY_HASH).toString("hex");
const INDEX_KEY = `cfg:v1:keyidx:${KEY_HASH_HEX}`;
const ENTRY = { workspace_id: WORKSPACE_ID, agent_id: AGENT_ID, config_version: "7" };
const UNAVAILABLE = { code: ErrorCodes.GATEWAY_UNAVAILABLE };

describe("RedisKeyIndexRepository", () => {
  let redis: IStartedRedis;
  let admin: Redis;
  let gateway: Redis;
  let repository: RedisKeyIndexRepository;

  beforeAll(async () => {
    redis = await startRedis();
    admin = await clientFor(redis.adminUrl);
    gateway = await clientFor(redis.s1GatewayUrl);
    repository = new RedisKeyIndexRepository(gateway);
  });

  beforeEach(async () => {
    await admin.flushall();
  });

  afterAll(async () => {
    await redis.stop();
    gateway.disconnect();
    admin.disconnect();
  });

  it("is null for an unknown key hash", async () => {
    await admin.hset(INDEX_KEY, ENTRY);

    await expect(repository.find(fakeHash(0xcd))).resolves.toBeNull();
  });

  it("reads the workspace, agent and version", async () => {
    await admin.hset(INDEX_KEY, ENTRY);

    const entry = await repository.find(KEY_HASH);

    expect(entry?.workspaceId.value).toBe(WORKSPACE_ID);
    expect(entry?.agentId).toBe(AGENT_ID);
    expect(entry?.configVersion.value).toBe(7n);
  });

  it("keeps a version above 2^53 exact", async () => {
    await admin.hset(INDEX_KEY, { ...ENTRY, config_version: "9007199254740993" });

    const entry = await repository.find(KEY_HASH);

    expect(entry?.configVersion.value).toBe(9_007_199_254_740_993n);
  });

  it.each(["workspace_id", "agent_id", "config_version"])(
    "refuses an entry without %s",
    async (field) => {
      await admin.hset(INDEX_KEY, ENTRY);
      await admin.hdel(INDEX_KEY, field);

      await expect(repository.find(KEY_HASH)).rejects.toMatchObject(UNAVAILABLE);
    },
  );

  it.each<[string, Partial<typeof ENTRY>]>([
    ["a workspace id that is not a UUID", { workspace_id: "not-a-uuid" }],
    ["a version that is not a number", { config_version: "seven" }],
    ["version 0", { config_version: "0" }],
    ["an empty agent id", { agent_id: "" }],
  ])("refuses %s", async (_name, overrides) => {
    await admin.hset(INDEX_KEY, { ...ENTRY, ...overrides });

    await expect(repository.find(KEY_HASH)).rejects.toMatchObject(UNAVAILABLE);
  });

  it("refuses a key of the wrong type without showing the key hash", async () => {
    await admin.set(INDEX_KEY, "not-a-hash");

    const error: unknown = await repository.find(KEY_HASH).catch((e: unknown) => e);

    expect(error).toMatchObject(UNAVAILABLE);
    expect(inspect(error, { showHidden: true, depth: Infinity })).not.toContain(KEY_HASH_HEX);
  });

  it("fails in time when Redis does not answer, without the key hash in the error", async () => {
    const server = await startSilentServer();
    const client = createRedisClient({
      url: server.url,
      username: "s1_gateway",
      password: "unused",
      commandTimeoutMs: 200,
    });
    client.on("error", () => undefined);
    await client.connect().catch(() => undefined);
    const started = performance.now();

    const error: unknown = await new RedisKeyIndexRepository(client)
      .find(KEY_HASH)
      .catch((e: unknown) => e);
    const waitedMs = performance.now() - started;
    client.disconnect();
    await server.stop();

    expect(error).toMatchObject(UNAVAILABLE);
    expect(waitedMs).toBeLessThan(2_000);
    expect(inspect(error, { showHidden: true, depth: Infinity })).not.toContain(KEY_HASH_HEX);
  });
});
