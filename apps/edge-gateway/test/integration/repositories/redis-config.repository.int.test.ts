import { createHash } from "node:crypto";
import { inspect } from "node:util";
import { ErrorCodes } from "@vetoflux/errors";
import { AgentStatus, encodeWorkspaceConfig } from "@vetoflux/proto";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { IConfigPointer } from "../../../src/application/ports/repositories/config.repository.port.ts";
import { UpstreamName } from "../../../src/domain/value-objects/upstream-name.value-object.ts";
import { ConfigVersion } from "../../../src/domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../../src/domain/value-objects/workspace-id.value-object.ts";
import { RedisConfigRepository } from "../../../src/infrastructure/repositories/redis-config.repository.ts";
import { createRedisClient } from "../../../src/infrastructure/services/redis/redis-client.ts";
import {
  aBundleMessage,
  aCredentialMessage,
  aHeaderMessage,
  anAgentMessage,
  anUpstreamMessage,
} from "../../builders/bundle-message.builder.ts";
import { AGENT_ID, WORKSPACE_ID, aPolicyBundle } from "../../builders/workspace-config.builder.ts";
import { clientFor, startSilentServer } from "../redis-clients.ts";

const OTHER_WORKSPACE_ID = "11111111-1111-4111-8111-999999999999";
const HASH = "ab".repeat(32);
const WORKSPACE = WorkspaceId.create(WORKSPACE_ID);
const OTHER_WORKSPACE = WorkspaceId.create(OTHER_WORKSPACE_ID);
const UNAVAILABLE = { code: ErrorCodes.GATEWAY_UNAVAILABLE };

const currentKey = (workspaceId: string): string => `cfg:v1:{${workspaceId}}:current`;
const bundleKey = (workspaceId: string, version: string): string =>
  `cfg:v1:{${workspaceId}}:bundle:${version}`;
const hashOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const pointerFor = (bytes: Uint8Array, version = 7n): IConfigPointer => ({
  version: ConfigVersion.create(version),
  bundleHash: hashOf(bytes),
});

// The pointer hash always matches these bytes, so only the policy check can refuse them.
function bundleWithPolicy(policyBytes: Uint8Array, policyHash: Uint8Array): Uint8Array {
  const header = aHeaderMessage({
    policyVersionId: "policy-1",
    policyBundleHash: Buffer.from(policyHash),
  });
  return encodeWorkspaceConfig(aBundleMessage({ header, policyBundle: Buffer.from(policyBytes) }));
}

describe("RedisConfigRepository", () => {
  let redis: IStartedRedis;
  let admin: Redis;
  let gateway: Redis;
  let repository: RedisConfigRepository;

  beforeAll(async () => {
    redis = await startRedis();
    admin = await clientFor(redis.adminUrl);
    gateway = await clientFor(redis.s1GatewayUrl);
    repository = new RedisConfigRepository(gateway);
  });

  beforeEach(async () => {
    await admin.flushall();
  });

  afterAll(async () => {
    await redis.stop();
    gateway.disconnect();
    admin.disconnect();
  });

  async function seedCurrent(fields: Record<string, string>, id = WORKSPACE_ID): Promise<void> {
    await admin.hset(currentKey(id), { published_at: "1798600000000", ...fields });
  }

  async function seedBundle(bytes: Uint8Array, id = WORKSPACE_ID, version = "7"): Promise<void> {
    await admin.set(bundleKey(id, version), Buffer.from(bytes));
  }

  describe("findCurrent", () => {
    it("is null when nothing is published", async () => {
      await expect(repository.findCurrent(WORKSPACE)).resolves.toBeNull();
    });

    it("reads the version and the hash", async () => {
      await seedCurrent({ config_version: "7", bundle_hash: HASH, publication_id: "ignored" });

      const pointer = await repository.findCurrent(WORKSPACE);

      expect(pointer?.version.value).toBe(7n);
      expect(pointer?.bundleHash).toBe(HASH);
    });

    it("keeps a version above 2^53 exact", async () => {
      await seedCurrent({ config_version: "9007199254740993", bundle_hash: HASH });

      const pointer = await repository.findCurrent(WORKSPACE);

      expect(pointer?.version.value).toBe(9_007_199_254_740_993n);
    });

    it("refuses a pointer without a bundle hash", async () => {
      await seedCurrent({ config_version: "7" });

      await expect(repository.findCurrent(WORKSPACE)).rejects.toMatchObject(UNAVAILABLE);
    });

    it.each(["", "ab", "AB".repeat(32), "zz".repeat(32), `${HASH}ab`])(
      "refuses the bundle hash '%s'",
      async (bundleHash) => {
        await seedCurrent({ config_version: "7", bundle_hash: bundleHash });

        await expect(repository.findCurrent(WORKSPACE)).rejects.toMatchObject(UNAVAILABLE);
      },
    );

    it.each(["", "abc", "1.5", "0", "-1", "0x7"])("refuses the version '%s'", async (version) => {
      await seedCurrent({ config_version: version, bundle_hash: HASH });

      await expect(repository.findCurrent(WORKSPACE)).rejects.toMatchObject(UNAVAILABLE);
    });

    it("refuses a key of the wrong type without showing the command in the error", async () => {
      await admin.set(currentKey(WORKSPACE_ID), "not-a-hash");

      const error: unknown = await repository.findCurrent(WORKSPACE).catch((e: unknown) => e);

      expect(error).toMatchObject(UNAVAILABLE);
      const text = inspect(error, { showHidden: true, depth: Infinity });
      expect(text).not.toContain(WORKSPACE_ID);
      expect(text).not.toContain("cfg:v1");
    });

    it("never reads another workspace's pointer", async () => {
      await seedCurrent({ config_version: "9", bundle_hash: HASH }, OTHER_WORKSPACE_ID);

      await expect(repository.findCurrent(WORKSPACE)).resolves.toBeNull();
      const own = await repository.findCurrent(OTHER_WORKSPACE);
      expect(own?.version.value).toBe(9n);
    });

    it("reads only the key with literal braces", async () => {
      await admin.hset(`cfg:v1:${WORKSPACE_ID}:current`, {
        config_version: "7",
        bundle_hash: HASH,
      });

      await expect(repository.findCurrent(WORKSPACE)).resolves.toBeNull();
    });
  });

  describe("findBundle", () => {
    it("is null when the bundle is gone", async () => {
      const bytes = encodeWorkspaceConfig(aBundleMessage());

      await expect(repository.findBundle(WORKSPACE, pointerFor(bytes))).resolves.toBeNull();
    });

    it("decodes a bundle to the domain", async () => {
      const bytes = encodeWorkspaceConfig(aBundleMessage());
      await seedBundle(bytes);

      const config = await repository.findBundle(WORKSPACE, pointerFor(bytes));

      expect(config?.workspaceId.value).toBe(WORKSPACE_ID);
      expect(config?.version.value).toBe(7n);
      expect(config?.agentById(AGENT_ID)?.name).toBe("support-bot");
    });

    it("keeps binary bytes as they are", async () => {
      const everyByte = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
      const bytes = encodeWorkspaceConfig(
        aBundleMessage({
          upstreams: [
            anUpstreamMessage({ credential: aCredentialMessage({ ciphertext: everyByte }) }),
          ],
        }),
      );
      await seedBundle(bytes);

      const config = await repository.findBundle(WORKSPACE, pointerFor(bytes));

      expect(config?.upstreamByName(UpstreamName.create("github"))?.credential?.ciphertext).toEqual(
        Uint8Array.from(everyByte),
      );
    });

    it("keeps a policy that matches its hash byte for byte", async () => {
      const policy = aPolicyBundle(Uint8Array.from({ length: 256 }, (_, index) => index));
      const bytes = bundleWithPolicy(policy.bytes, policy.hash);
      await seedBundle(bytes);

      const config = await repository.findBundle(WORKSPACE, pointerFor(bytes));

      expect(config?.policyBundle).toEqual(policy);
    });

    it("refuses a config whose policy bytes do not match the hash", async () => {
      const bytes = bundleWithPolicy(Buffer.from("another policy"), aPolicyBundle().hash);
      await seedBundle(bytes);

      await expect(repository.findBundle(WORKSPACE, pointerFor(bytes))).rejects.toMatchObject(
        UNAVAILABLE,
      );
    });

    it("never loads a bundle whose SHA-256 does not match", async () => {
      const published = encodeWorkspaceConfig(aBundleMessage());
      await seedBundle(
        encodeWorkspaceConfig(aBundleMessage({ agents: [anAgentMessage({ name: "changed" })] })),
      );

      await expect(repository.findBundle(WORKSPACE, pointerFor(published))).rejects.toMatchObject(
        UNAVAILABLE,
      );
    });

    it("refuses bytes that do not decode, even with a matching hash", async () => {
      const bytes = Buffer.from([0x0a, 0x7f, 0x01]);
      await seedBundle(bytes);

      await expect(repository.findBundle(WORKSPACE, pointerFor(bytes))).rejects.toMatchObject(
        UNAVAILABLE,
      );
    });

    it("refuses a bundle with an enum it does not know", async () => {
      const unknown: number = 99;
      const bytes = encodeWorkspaceConfig(
        aBundleMessage({ agents: [anAgentMessage({ status: unknown as AgentStatus })] }),
      );
      await seedBundle(bytes);

      await expect(repository.findBundle(WORKSPACE, pointerFor(bytes))).rejects.toMatchObject(
        UNAVAILABLE,
      );
    });

    it("refuses a bundle key of the wrong type", async () => {
      await admin.hset(bundleKey(WORKSPACE_ID, "7"), { field: "value" });

      await expect(
        repository.findBundle(WORKSPACE, pointerFor(Buffer.alloc(0))),
      ).rejects.toMatchObject(UNAVAILABLE);
    });

    it("never reads another workspace's bundle", async () => {
      const bytes = encodeWorkspaceConfig(
        aBundleMessage({ header: aHeaderMessage({ workspaceId: OTHER_WORKSPACE_ID }) }),
      );
      await seedBundle(bytes, OTHER_WORKSPACE_ID);

      await expect(repository.findBundle(WORKSPACE, pointerFor(bytes))).resolves.toBeNull();
    });
  });

  describe("when Redis does not answer", () => {
    it.each<[string, (silent: RedisConfigRepository) => Promise<unknown>]>([
      ["findCurrent", (silent) => silent.findCurrent(WORKSPACE)],
      ["findBundle", (silent) => silent.findBundle(WORKSPACE, pointerFor(Buffer.alloc(0)))],
    ])("%s fails in time and hides the command", async (_name, read) => {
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

      const error: unknown = await read(new RedisConfigRepository(client)).catch((e: unknown) => e);
      const waitedMs = performance.now() - started;
      client.disconnect();
      await server.stop();

      expect(error).toMatchObject(UNAVAILABLE);
      expect(waitedMs).toBeLessThan(2_000);
      const text = inspect(error, { showHidden: true, depth: Infinity });
      expect(text).not.toContain(WORKSPACE_ID);
      expect(text).not.toContain("cfg:v1");
    });
  });
});
