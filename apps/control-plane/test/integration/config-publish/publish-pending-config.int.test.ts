import type { INestApplicationContext } from "@nestjs/common";
import { LocalKeyEncryptionKey, openEnvelope, sealEnvelope, sha256 } from "@vetoflux/crypto";
import {
  CredentialState,
  decodeWorkspaceConfig,
  type SealedCredential,
  type Upstream,
  type WorkspaceConfig,
} from "@vetoflux/proto";
import { ErrorCodes } from "@vetoflux/errors";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { createConfigPublisher } from "../../../src/config-publisher/config-publisher.factory.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { PublicationErrors } from "../../../src/modules/config-publish/domain/enums/publication-error.enum.ts";
import { PublicationStatuses } from "../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { PolicyStatuses } from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { DatabaseRoleError } from "../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfigPublisherConfig } from "../../builders/config-publisher-config.builder.ts";
import { CapturedLogDestination } from "../../fakes/shared/services/captured-log-destination.ts";
import { seedAdminAgent, seedAdminKey } from "../agents/agents-seed.ts";
import { BUNDLE, publishDraft, seedVersion, versionId } from "../policies/policies-seed.ts";
import {
  requireUrl,
  rowId,
  seedAdminCredential,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../upstreams/upstreams-seed.ts";
import { publicationsOf, seedPublication, statusesOf } from "./publications-seed.ts";
import { clientFor } from "./redis-clients.ts";

const AGENT = rowId(201);
const UPSTREAM = rowId(101);
const OTHER_UPSTREAM = rowId(102);
const PLAINTEXT = '{"secret":"sk-live-made-up-value-1234"}';
const STORED_KEK_BYTES = new Uint8Array(32).fill(0x44);
const GATEWAY_KEK_BYTES = new Uint8Array(32).fill(0x55);
const STORED_KEK = new LocalKeyEncryptionKey("local-dev-1", STORED_KEK_BYTES);
const GATEWAY_KEK = new LocalKeyEncryptionKey("local-gateway-1", GATEWAY_KEK_BYTES);
const WAIT = { timeout: 15_000, interval: 25 };

const currentKey = (workspaceId: string): string => `cfg:v1:{${workspaceId}}:current`;
const bundleKey = (workspaceId: string, version: string): string =>
  `cfg:v1:{${workspaceId}}:bundle:${version}`;
const indexKey = (hashByte: number): string =>
  `cfg:v1:keyidx:${Buffer.alloc(32, hashByte).toString("hex")}`;
const gatewayBinding = (upstreamId: string): string =>
  `vetoflux:gateway-credential:v1|${WORKSPACE_A}|${upstreamId}|1`;

describe("the config publisher process", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let redis: IStartedRedis;
  let store: Redis;
  let logs: CapturedLogDestination;
  let running: INestApplicationContext[] = [];

  async function startPublisher(overrides: Record<string, string> = {}): Promise<void> {
    const control = new URL(redis.s4ControlUrl);
    const config = aConfigPublisherConfig()
      .with({
        CONFIG_PUBLISHER_DATABASE_URL: requireUrl(urls, "s4_publisher"),
        REDIS_URL: `redis://${control.host}`,
        REDIS_USERNAME: control.username,
        REDIS_PASSWORD: control.password,
        ...overrides,
      })
      .build();
    running.push(await createConfigPublisher(config, { logDestination: logs }));
  }

  async function seedSealedUpstream(id: string, name: string, credentialId: string): Promise<void> {
    await seedAdminUpstream(admin, id, WORKSPACE_A, name);
    await admin.$executeRaw`UPDATE upstreams SET auth_type = 'bearer' WHERE id = ${id}::uuid`;
    const sealed = await sealEnvelope(
      STORED_KEK,
      new TextEncoder().encode(PLAINTEXT),
      `vetoflux:upstream-credential:v1|${WORKSPACE_A}|${id}|1`,
    );
    await seedAdminCredential(admin, {
      id: credentialId,
      workspaceId: WORKSPACE_A,
      upstreamId: id,
      version: 1,
      isCurrent: true,
    });
    await admin.$executeRaw`
      UPDATE upstream_credentials
      SET ciphertext = ${Buffer.from(sealed.ciphertext)}, nonce = ${Buffer.from(sealed.nonce)},
          wrapped_dek = ${Buffer.from(sealed.wrappedDek)}, kek_id = ${sealed.kekId}
      WHERE id = ${credentialId}::uuid`;
  }

  async function published(workspaceId: string, version: string): Promise<WorkspaceConfig> {
    await expect
      .poll(() => store.hget(currentKey(workspaceId), "config_version"), WAIT)
      .toBe(version);
    const bytes = await store.getBuffer(bundleKey(workspaceId, version));
    if (bytes === null) {
      throw new Error("the pointer names a missing bundle");
    }
    expect(Buffer.from(sha256(bytes)).toString("hex")).toBe(
      await store.hget(currentKey(workspaceId), "bundle_hash"),
    );
    return decodeWorkspaceConfig(bytes);
  }

  function credentialOf(upstreams: Upstream[], id: string): SealedCredential {
    const credential = upstreams.find((upstream) => upstream.id === id)?.credential;
    if (credential === undefined) {
      throw new Error(`no credential for upstream ${id}`);
    }
    return credential;
  }

  beforeAll(async () => {
    admin = createPrismaClient(adminUrl);
    redis = await startRedis();
    store = await clientFor(redis.adminUrl);
  });

  afterAll(async () => {
    store.disconnect();
    await admin.$disconnect();
    await redis.stop();
  });

  beforeEach(async () => {
    logs = new CapturedLogDestination();
    await seedUsersAndWorkspaces(admin);
    await store.flushall();
  });

  afterEach(async () => {
    await Promise.all(running.map((app) => app.close()));
    running = [];
  });

  it("publishes a bundle that decodes and matches its hash, and finishes the rows", async () => {
    await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot");
    await seedAdminKey(admin, {
      id: rowId(211),
      workspaceId: WORKSPACE_A,
      agentId: AGENT,
      hashByte: 1,
    });
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 2 });

    await startPublisher();
    const config = await published(WORKSPACE_A, "2");

    expect(config.header).toMatchObject({ workspaceId: WORKSPACE_A, configVersion: 2n });
    expect(config.agents.map((agent) => [agent.name, agent.keys.length])).toEqual([
      ["support-bot", 1],
    ]);
    expect(await store.hgetall(indexKey(1))).toEqual({
      workspace_id: WORKSPACE_A,
      agent_id: AGENT,
      config_version: "2",
    });
    await expect
      .poll(() => statusesOf(admin, WORKSPACE_A), WAIT)
      .toEqual(["1:superseded", "2:written"]);
    const [, written] = await publicationsOf(admin, WORKSPACE_A);
    expect(written?.hash).toBe(await store.hget(currentKey(WORKSPACE_A), "bundle_hash"));
  });

  it("puts the active policy's stored bytes, hash and version id into the bundle", async () => {
    const id = versionId(310);
    const status = PolicyStatuses.DRAFT;
    await seedVersion(admin, { workspaceId: WORKSPACE_A, id, versionNo: 1, status });
    await publishDraft(admin, WORKSPACE_A, id);
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    await startPublisher();
    const { header, policyBundle } = await published(WORKSPACE_A, "1");

    expect(header?.policyVersionId).toBe(id.value);
    expect(header?.policyBundleHash).toEqual(Buffer.from(sha256(BUNDLE)));
    expect(policyBundle).toEqual(Buffer.from(BUNDLE));
  });

  it("a policy that cannot be encoded does not hold up revoked keys", async () => {
    const id = versionId(310);
    const status = PolicyStatuses.DRAFT;
    await seedVersion(admin, { workspaceId: WORKSPACE_A, id, versionNo: 1, status });
    await admin.$executeRaw`
      UPDATE workspaces SET active_policy_version_id = ${id.value}::uuid
      WHERE id = ${WORKSPACE_A}::uuid`;
    await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot");
    await seedAdminKey(admin, {
      id: rowId(211),
      workspaceId: WORKSPACE_A,
      agentId: AGENT,
      hashByte: 1,
      revokedAt: "2026-12-23T00:00:00Z",
    });
    await store.hset(indexKey(1), { workspace_id: WORKSPACE_A, agent_id: AGENT });
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });
    await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 1 });
    const failure = (): Record<string, unknown> | undefined =>
      logs
        .entries()
        .find((entry) => entry["msg"] === "Config publish failed; it will be tried again");

    await startPublisher();

    await expect.poll(() => store.exists(indexKey(1)), WAIT).toBe(0);
    await published(WORKSPACE_B, "1");
    await expect.poll(failure, WAIT).toMatchObject({
      workspace_id: WORKSPACE_A,
      reason: PublicationErrors.BUILD_FAILED,
      error_code: ErrorCodes.INTERNAL,
    });
    expect(await store.keys(`cfg:v1:{${WORKSPACE_A}}:*`)).toEqual([]);
    expect(await statusesOf(admin, WORKSPACE_A)).toEqual(["1:pending"]);
    expect(logs.lines().join("")).not.toContain(Buffer.alloc(32, 1).toString("hex"));
  });

  it("seals each credential for the gateway's key and for its own upstream only", async () => {
    await seedSealedUpstream(UPSTREAM, "github-mcp", rowId(231));
    await seedSealedUpstream(OTHER_UPSTREAM, "jira-mcp", rowId(232));
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    await startPublisher();
    const { upstreams } = await published(WORKSPACE_A, "1");

    const credential = credentialOf(upstreams, UPSTREAM);
    const opened = await openEnvelope(GATEWAY_KEK, credential, gatewayBinding(UPSTREAM));
    expect(new TextDecoder().decode(opened ?? undefined)).toBe(PLAINTEXT);
    expect(await openEnvelope(GATEWAY_KEK, credential, gatewayBinding(OTHER_UPSTREAM))).toBeNull();
    const storedKekWithGatewayId = new LocalKeyEncryptionKey(GATEWAY_KEK.id, STORED_KEK_BYTES);
    expect(
      await openEnvelope(storedKekWithGatewayId, credential, gatewayBinding(UPSTREAM)),
    ).toBeNull();
  });

  it("publishes the rest when one credential cannot be opened, and logs that upstream", async () => {
    await seedSealedUpstream(UPSTREAM, "github-mcp", rowId(231));
    await seedAdminUpstream(admin, OTHER_UPSTREAM, WORKSPACE_A, "broken-mcp");
    await admin.$executeRaw`
      UPDATE upstreams SET auth_type = 'bearer' WHERE id = ${OTHER_UPSTREAM}::uuid`;
    await seedAdminCredential(admin, {
      id: rowId(232),
      workspaceId: WORKSPACE_A,
      upstreamId: OTHER_UPSTREAM,
      version: 1,
      isCurrent: true,
    });
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    await startPublisher();
    const { upstreams } = await published(WORKSPACE_A, "1");

    expect(upstreams.map((upstream) => [upstream.id, upstream.credentialState])).toEqual([
      [UPSTREAM, CredentialState.CREDENTIAL_STATE_SEALED],
      [OTHER_UPSTREAM, CredentialState.CREDENTIAL_STATE_UNAVAILABLE],
    ]);
    await expect
      .poll(() => logs.entries().filter((entry) => entry["upstream_ids"] !== undefined), WAIT)
      .toMatchObject([{ workspace_id: WORKSPACE_A, upstream_ids: [OTHER_UPSTREAM] }]);
  });

  it("two publishers publish every workspace once and leave no row behind", async () => {
    for (const workspaceId of [WORKSPACE_A, WORKSPACE_B]) {
      for (const version of [1, 2, 3]) {
        await seedPublication(admin, { workspaceId, version });
      }
    }

    await Promise.all([startPublisher(), startPublisher()]);

    for (const workspaceId of [WORKSPACE_A, WORKSPACE_B]) {
      await published(workspaceId, "3");
      await expect
        .poll(() => statusesOf(admin, workspaceId), WAIT)
        .toEqual(["1:superseded", "2:superseded", "3:written"]);
    }
    const publishes = logs.entries().filter((entry) => entry["msg"] === "Config published");
    expect(publishes).toHaveLength(2);
  });

  it("removes a revoked key and publishes above Redis's version when Redis is ahead", async () => {
    await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot");
    await seedAdminKey(admin, {
      id: rowId(211),
      workspaceId: WORKSPACE_A,
      agentId: AGENT,
      hashByte: 1,
      revokedAt: "2026-12-23T00:00:00Z",
    });
    await store.hset(indexKey(1), { workspace_id: WORKSPACE_A, agent_id: AGENT });
    await store.hset(currentKey(WORKSPACE_A), {
      config_version: "9",
      bundle_hash: "aa".repeat(32),
    });
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    await startPublisher();
    await published(WORKSPACE_A, "10");

    await expect
      .poll(() => statusesOf(admin, WORKSPACE_A), WAIT)
      .toEqual(["1:failed", "10:written"]);
    expect(await store.exists(indexKey(1))).toBe(0);
    expect((await publicationsOf(admin, WORKSPACE_A))[0]?.error).toBe("redis_ahead");
  });

  it("removes a revoked key although the workspace's pointer cannot be read", async () => {
    await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot");
    await seedAdminKey(admin, {
      id: rowId(211),
      workspaceId: WORKSPACE_A,
      agentId: AGENT,
      hashByte: 1,
      revokedAt: "2026-12-23T00:00:00Z",
    });
    await store.hset(indexKey(1), { workspace_id: WORKSPACE_A, agent_id: AGENT });
    await store.hset(currentKey(WORKSPACE_A), { config_version: "not a version" });
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });
    await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 1 });

    await startPublisher();

    await expect.poll(() => store.exists(indexKey(1)), WAIT).toBe(0);
    await published(WORKSPACE_B, "1");
  });

  it("refuses to start when its Redis login lacks a right", async () => {
    await store.call("ACL", "SETUSER", "s4_control", "-persist");
    try {
      await expect(startPublisher()).rejects.toMatchObject({ code: ErrorCodes.INTERNAL });
    } finally {
      await store.call("ACL", "SETUSER", "s4_control", "+persist");
    }
  });

  it("asks for a new publication at startup when Redis lost a written one", async () => {
    await seedPublication(admin, {
      workspaceId: WORKSPACE_A,
      version: 4,
      status: PublicationStatuses.WRITTEN,
    });

    await startPublisher();

    await published(WORKSPACE_A, "5");
    await expect
      .poll(() => statusesOf(admin, WORKSPACE_A), WAIT)
      .toEqual(["4:written", "5:written"]);
  });

  it("keeps the rows pending and keeps running when Redis refuses its login", async () => {
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    await startPublisher({ REDIS_PASSWORD: "made-up-wrong-password" });

    await expect
      .poll(() => logs.lines().join(""), WAIT)
      .toContain("Config publish failed; it will be tried again");
    expect(await statusesOf(admin, WORKSPACE_A)).toEqual(["1:pending"]);
    expect(await store.keys("*")).toEqual([]);
    expect(logs.lines().join("")).not.toContain("made-up-wrong-password");
  });

  it.each(["s4_app", "s4_system"])("refuses to start with the login %s", async (login) => {
    await expect(
      startPublisher({ CONFIG_PUBLISHER_DATABASE_URL: requireUrl(urls, login) }),
    ).rejects.toThrow(DatabaseRoleError);
  });

  it("logs no credential, key hash or password", async () => {
    await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot");
    await seedAdminKey(admin, {
      id: rowId(211),
      workspaceId: WORKSPACE_A,
      agentId: AGENT,
      hashByte: 1,
    });
    await seedSealedUpstream(UPSTREAM, "github-mcp", rowId(231));
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    await startPublisher();
    await published(WORKSPACE_A, "1");

    const shown = logs.lines().join("");
    for (const hidden of [
      "sk-live-made-up-value-1234",
      Buffer.alloc(32, 1).toString("hex"),
      new URL(redis.s4ControlUrl).password,
      new URL(requireUrl(urls, "s4_publisher")).password,
    ]) {
      expect(shown).not.toContain(hidden);
    }
  });
});
