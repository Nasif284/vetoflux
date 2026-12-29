import { ErrorCodes, type DomainError } from "@vetoflux/errors";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { IPointerTarget } from "../../../../src/modules/config-publish/application/ports/services/config-store.port.ts";
import { BundleHash } from "../../../../src/modules/config-publish/domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../../../src/modules/config-publish/domain/value-objects/config-version.value-object.ts";
import { createRedisClient } from "../../../../src/modules/config-publish/infrastructure/services/redis/redis-client.ts";
import { RedisConfigStore } from "../../../../src/modules/config-publish/infrastructure/services/redis/redis-config-store.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { rejectionOf } from "../../upstreams/upstreams-seed.ts";
import { clientFor } from "../redis-clients.ts";

const WS = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000aa");
const AGENT = "0193a5e0-7b1c-7d2e-8f3a-0000000000a1";
const CURRENT = `cfg:v1:{${WS.value}}:current`;
const CHANNEL = "cfg:v1:changed";
const PUBLISHED_AT = new Date("2026-12-24T10:00:00.123Z");
const HASH = BundleHash.create(new Uint8Array(32).fill(0xcd));

const version = (value: bigint): ConfigVersion => ConfigVersion.create(value);
const bundleKey = (value: number): string => `cfg:v1:{${WS.value}}:bundle:${String(value)}`;
const keyHash = (byte: number): Uint8Array => new Uint8Array(32).fill(byte);
const indexKey = (byte: number): string =>
  `cfg:v1:keyidx:${Buffer.from(keyHash(byte)).toString("hex")}`;
const PUBLICATION = "0193a5e0-7b1c-7d2e-8f3a-0000000000d1";
const BUNDLE_TTL = 300;
const target = (value: bigint): IPointerTarget => ({
  version: version(value),
  publicationId: PUBLICATION,
  needsRetry: false,
  hash: HASH,
  publishedAt: PUBLISHED_AT,
});

describe("RedisConfigStore as s4_control", () => {
  let redis: IStartedRedis;
  let admin: Redis;
  let client: Redis;
  let store: RedisConfigStore;

  beforeAll(async () => {
    redis = await startRedis();
    admin = await clientFor(redis.adminUrl);
    client = await clientFor(redis.s4ControlUrl);
  });

  afterAll(async () => {
    admin.disconnect();
    client.disconnect();
    await redis.stop();
  });

  beforeEach(async () => {
    await admin.flushall();
    await admin.script("FLUSH");
    store = new RedisConfigStore(client);
  });

  /** Writes the bundle, then moves the pointer to it. */
  async function publish(value: bigint): Promise<"moved" | "not_moved"> {
    await store.writeBundle(WS, version(value), keyHash(1));
    return store.movePointer(WS, target(value));
  }

  /** Collects what a gateway would hear while `work` runs. */
  async function heardDuring(work: () => Promise<unknown>): Promise<string[]> {
    const listener = await clientFor(redis.adminUrl);
    const heard: string[] = [];
    listener.on("message", (_channel, message) => heard.push(message));
    await listener.subscribe(CHANNEL);
    await work();
    // The marker arrives after every earlier message, so nothing can still be on its way.
    const marked = new Promise<void>((resolve) => {
      listener.on("message", (_channel, message) => {
        if (message === "marker") {
          resolve();
        }
      });
    });
    await admin.publish(CHANNEL, "marker");
    await marked;
    listener.disconnect();
    return heard.filter((message) => message !== "marker");
  }

  describe("the pointer", () => {
    it("is missing before the first publish", async () => {
      expect(await store.current(WS)).toBeNull();
    });

    it("moves to the first version and tells the gateways", async () => {
      const heard = await heardDuring(async () => {
        expect(await publish(5n)).toBe("moved");
      });

      expect(await admin.hgetall(CURRENT)).toEqual({
        config_version: "5",
        bundle_hash: HASH.toHex(),
        published_at: String(PUBLISHED_AT.getTime()),
        publication_id: PUBLICATION,
        previous_version: "",
        needs_retry: "0",
      });
      expect(await admin.ttl(CURRENT)).toBe(-1);
      expect(heard.map((message) => JSON.parse(message) as unknown)).toEqual([
        { workspace_id: WS.value, config_version: "5" },
      ]);
      expect(await store.current(WS)).toEqual({
        version: version(5n),
        hash: HASH,
        publicationId: PUBLICATION,
        needsRetry: false,
      });
    });

    it("keeps that a retry is needed", async () => {
      await store.writeBundle(WS, version(5n), keyHash(1));
      await store.movePointer(WS, { ...target(5n), needsRetry: true });

      expect((await store.current(WS))?.needsRetry).toBe(true);
    });

    it("reads a pointer without a publication id, which an older publisher wrote", async () => {
      await admin.hset(CURRENT, { config_version: "5", bundle_hash: HASH.toHex() });

      expect(await store.current(WS)).toMatchObject({ publicationId: null, needsRetry: false });
    });

    it("never moves to a bundle that is gone", async () => {
      await publish(5n);

      const move = store.movePointer(WS, target(6n));

      expect(await rejectionOf(move)).toMatchObject({ code: ErrorCodes.CONFLICT });
      expect((await store.current(WS))?.version.value).toBe(5n);
      expect(await admin.ttl(bundleKey(5))).toBe(-1);
    });

    it.each([
      [9n, 10n],
      [9_007_199_254_740_992n, 9_007_199_254_740_993n],
    ])("moves from %s to %s", async (from, to) => {
      await publish(from);

      expect(await publish(to)).toBe("moved");
      expect((await store.current(WS))?.version.value).toBe(to);
    });

    it.each([
      [5n, 5n],
      [10n, 9n],
      [9_007_199_254_740_993n, 9_007_199_254_740_992n],
    ])("never lowers the version (%s to %s) and publishes only when it moved", async (from, to) => {
      await publish(from);

      const heard = await heardDuring(async () => {
        expect(await store.movePointer(WS, target(to))).toBe("not_moved");
      });

      expect(heard).toEqual([]);
      expect((await store.current(WS))?.version.value).toBe(from);
    });

    it.each(["", "abc", "-1", "05", "5.0", "99999999999999999999"])(
      "refuses to read or replace the stored version %j",
      async (stored) => {
        await admin.hset(CURRENT, { config_version: stored, bundle_hash: HASH.toHex() });

        for (const call of [store.current(WS), store.movePointer(WS, target(7n))]) {
          expect(await rejectionOf(call)).toMatchObject({ code: ErrorCodes.INTERNAL });
        }
        expect(await admin.hget(CURRENT, "config_version")).toBe(stored);
      },
    );

    it("refuses a stored hash that is not one", async () => {
      await admin.hset(CURRENT, { config_version: "5", bundle_hash: "abc" });

      expect(await rejectionOf(store.current(WS))).toMatchObject({ code: ErrorCodes.INTERNAL });
    });

    it("still moves after Redis forgot its scripts", async () => {
      await publish(5n);
      await admin.script("FLUSH");

      expect(await publish(6n)).toBe("moved");
    });
  });

  describe("bundles", () => {
    it("keeps the exact bytes, for a few minutes until the pointer names the bundle", async () => {
      const bytes = Uint8Array.from({ length: 256 }, (_value, index) => index);
      await store.writeBundle(WS, version(5n), bytes);

      expect(Uint8Array.from((await admin.getBuffer(bundleKey(5))) ?? [])).toEqual(bytes);
      expect(await admin.ttl(bundleKey(5))).toBeGreaterThan(BUNDLE_TTL - 10);
      expect(await admin.ttl(bundleKey(5))).toBeLessThanOrEqual(BUNDLE_TTL);

      await store.movePointer(WS, target(5n));

      expect(await admin.ttl(bundleKey(5))).toBe(-1);
    });

    it("expires the replaced bundle in the same step and deletes the one before it", async () => {
      await publish(5n);
      await publish(6n);

      expect(await admin.ttl(bundleKey(5))).toBeGreaterThan(BUNDLE_TTL - 10);
      expect(await admin.ttl(bundleKey(5))).toBeLessThanOrEqual(BUNDLE_TTL);
      expect(await admin.ttl(bundleKey(6))).toBe(-1);

      await publish(7n);

      expect((await admin.keys("*")).sort()).toEqual([bundleKey(6), bundleKey(7), CURRENT]);
    });

    it("holds() is true only while the bundle and every key entry are stored", async () => {
      const hashes = [keyHash(1), keyHash(2)];
      const holds = (): Promise<boolean> => store.holds(WS, version(5n), hashes);
      await publish(5n);
      expect(await holds()).toBe(false);

      await store.setKeyIndex(
        WS,
        version(5n),
        hashes.map((hash) => ({ keyHash: hash, agentId: AGENT })),
      );
      expect(await holds()).toBe(true);

      await admin.del(bundleKey(5));
      expect(await holds()).toBe(false);
    });

    it("deletes only the named bundle", async () => {
      await store.writeBundle(WS, version(5n), keyHash(1));
      await store.writeBundle(WS, version(6n), keyHash(1));

      await store.deleteBundle(WS, version(6n));

      expect(await admin.keys("*")).toEqual([bundleKey(5)]);
    });
  });

  describe("the key index", () => {
    it("points each key at its workspace, agent and version", async () => {
      await store.setKeyIndex(WS, version(5n), [
        { keyHash: keyHash(1), agentId: AGENT },
        { keyHash: keyHash(2), agentId: AGENT },
      ]);

      expect((await admin.keys("*")).sort()).toEqual([indexKey(1), indexKey(2)]);
      expect(await admin.hgetall(indexKey(1))).toEqual({
        workspace_id: WS.value,
        agent_id: AGENT,
        config_version: "5",
      });
    });

    it("deletes the given keys, also when some are already gone", async () => {
      await store.setKeyIndex(WS, version(5n), [
        { keyHash: keyHash(1), agentId: AGENT },
        { keyHash: keyHash(2), agentId: AGENT },
      ]);

      await store.deleteKeyIndex([keyHash(1), keyHash(3)]);

      expect(await admin.keys("*")).toEqual([indexKey(2)]);
    });

    it("handles no keys, and more keys than fit in one batch", async () => {
      const hashes = Array.from({ length: 1_201 }, (_value, index) => {
        const hash = new Uint8Array(32);
        new DataView(hash.buffer).setUint32(0, index);
        return hash;
      });
      await store.setKeyIndex(WS, version(5n), []);
      await store.deleteKeyIndex([]);

      await store.setKeyIndex(
        WS,
        version(5n),
        hashes.map((hash) => ({ keyHash: hash, agentId: AGENT })),
      );
      expect(await admin.dbsize()).toBe(1_201);

      await store.deleteKeyIndex(hashes);
      expect(await admin.dbsize()).toBe(0);
    });

    it("fails when any one entry could not be written", async () => {
      await admin.set(indexKey(2), "not a hash");

      const writing = store.setKeyIndex(WS, version(5n), [
        { keyHash: keyHash(1), agentId: AGENT },
        { keyHash: keyHash(2), agentId: AGENT },
      ]);

      expect(await rejectionOf(writing)).toMatchObject({ code: ErrorCodes.INTERNAL });
    });
  });

  it.each([
    ["write a session", ["SET", "sess:v1:a", "1"]],
    ["read a session", ["HGET", "sess:v1:a", "workspace_id"]],
    ["publish elsewhere", ["PUBLISH", "sess:v1:changed", "1"]],
    ["subscribe", ["SUBSCRIBE", CHANNEL]],
    ["read a bundle back", ["GET", bundleKey(5)]],
    ["run KEYS", ["KEYS", "*"]],
    ["run FLUSHALL", ["FLUSHALL"]],
    ["run CONFIG", ["CONFIG", "GET", "*"]],
    ["run ad-hoc EVAL", ["EVAL", "return 1", "0"]],
    ["change users", ["ACL", "SETUSER", "x"]],
  ])("s4_control cannot %s", async (_name, [command = "", ...args]) => {
    await expect(client.call(command, ...args)).rejects.toThrow(/NOPERM/);
  });

  it("prepare() loads the pointer script and proves the login's rights", async () => {
    await store.prepare();

    expect(await store.isReachable()).toBe(true);
    expect(await admin.keys("*")).toEqual([]);
  });

  it("prepare() fails for a login without a right the publisher needs", async () => {
    await admin.call("ACL", "SETUSER", "s4_control", "-persist");
    try {
      expect(await rejectionOf(store.prepare())).toMatchObject({ code: ErrorCodes.INTERNAL });
    } finally {
      await admin.call("ACL", "SETUSER", "s4_control", "+persist");
    }
  });

  it("its script cannot reach a key outside cfg:*", async () => {
    const sha = (await client.script("LOAD", "return redis.call('SET', KEYS[1], '1')")) as string;

    await expect(client.evalsha(sha, 1, "sess:v1:a")).rejects.toThrow(/NOPERM|ACL/i);
  });
});

describe("RedisConfigStore when Redis is not there", () => {
  const sockets = new Set<Socket>();
  let server: Server | null = null;
  let client: Redis | null = null;

  /** Accepts connections, answers the login, then never answers again. */
  async function silentRedis(): Promise<number> {
    server = createServer((socket) => {
      sockets.add(socket);
      socket.once("data", () => socket.write("+OK\r\n"));
      socket.on("error", () => undefined);
    });
    await new Promise<void>((resolve) => {
      server?.listen(0, "127.0.0.1", resolve);
    });
    return (server.address() as AddressInfo).port;
  }

  afterEach(async () => {
    client?.disconnect();
    sockets.forEach((socket) => socket.destroy());
    sockets.clear();
    const running = server;
    if (running !== null) {
      await new Promise((resolve) => running.close(resolve));
    }
    server = null;
  });

  function connect(port: number): Redis {
    client = createRedisClient({
      url: `redis://127.0.0.1:${String(port)}`,
      username: "s4_control",
      password: "made-up-password",
      commandTimeoutMs: 200,
    });
    client.on("error", () => undefined);
    client.connect().catch(() => undefined);
    return client;
  }

  it("gives up after the command timeout when Redis does not answer", async () => {
    const redis = connect(await silentRedis());
    await new Promise((resolve) => redis.once("ready", resolve));
    const store = new RedisConfigStore(redis);
    const started = performance.now();

    const errors = await Promise.all([
      rejectionOf(store.current(WS)),
      rejectionOf(store.setKeyIndex(WS, version(5n), [{ keyHash: keyHash(1), agentId: AGENT }])),
      rejectionOf(store.movePointer(WS, target(5n))),
    ]);

    expect(performance.now() - started).toBeLessThan(2_000);
    expect(await store.isReachable()).toBe(false);
    for (const error of errors) {
      expect(error).toMatchObject({ code: ErrorCodes.DEPENDENCY_UNAVAILABLE });
    }
  });

  it("fails at once instead of queueing while disconnected", async () => {
    const port = await silentRedis();
    await new Promise((resolve) => server?.close(resolve));
    server = null;
    const store = new RedisConfigStore(connect(port));

    expect(await rejectionOf(store.writeBundle(WS, version(5n), keyHash(1)))).toMatchObject({
      code: ErrorCodes.DEPENDENCY_UNAVAILABLE,
    });
  });

  it("keeps the bundle, the key hashes and the password out of its errors", async () => {
    const redis = connect(await silentRedis());
    await new Promise((resolve) => redis.once("ready", resolve));
    const store = new RedisConfigStore(redis);

    const errors = (await Promise.all([
      rejectionOf(store.writeBundle(WS, version(5n), Buffer.from("bundle-bytes"))),
      rejectionOf(store.deleteKeyIndex([keyHash(1)])),
    ])) as DomainError[];

    const shown = inspect(errors, { depth: 10, showHidden: true });
    expect(shown).not.toContain("bundle-bytes");
    expect(shown).not.toContain(Buffer.from("bundle-bytes").toString("hex", 0, 4));
    expect(shown).not.toContain(indexKey(1));
    expect(shown).not.toContain("made-up-password");
  });
});
