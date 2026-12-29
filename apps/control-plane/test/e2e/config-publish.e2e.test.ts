import { randomUUID } from "node:crypto";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import type { INestApplicationContext } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { LocalKeyEncryptionKey, openEnvelope, sha256 } from "@vetoflux/crypto";
import {
  AgentStatus,
  CredentialState,
  decodeWorkspaceConfig,
  ToolStatus,
  type Tool,
  type WorkspaceConfig,
} from "@vetoflux/proto";
import { createTestCertificate, FakeMcpServer, type ITestCertificate } from "@vetoflux/testkit/mcp";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { createConfigPublisher } from "../../src/config-publisher/config-publisher.factory.ts";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfigPublisherConfig } from "../builders/config-publisher-config.builder.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { clientFor } from "../integration/config-publish/redis-clients.ts";
import { requireUrl } from "../integration/upstreams/upstreams-seed.ts";
import {
  addUpstream,
  bearerUpstreamInput,
  call,
  createAgent,
  createKey,
  type IAgentBody,
  type ICreatedKeyBody,
  type IUpstreamBody,
} from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import type { IToolBody } from "./fixtures/tools-e2e.fixtures.ts";
import { MCP_HOST, withFakeUpstreamNetwork } from "./fixtures/upstream-transport.override.ts";
import {
  pageOf,
  PASSWORD,
  WorkspaceWorld,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

const CREDENTIAL_KEY = Buffer.alloc(32, 0x61);
const GATEWAY_KEY = Buffer.alloc(32, 0x62);
const GATEWAY_KEY_ID = "local-gateway-e2e";
const DESCRIPTION_MARKER = "description-marker-5c1e";
const INDEX_PREFIX = "cfg:v1:keyidx:";
const WAIT = { timeout: 15_000, interval: 25 };

interface IScene {
  owner: ITestUser;
  workspace: IWorkspaceBody;
  agent: IAgentBody;
  upstream: IUpstreamBody;
  credentialValue: string;
}

/** The UUID behind a public id such as `ws_…`. */
function uuidOf(publicId: string): string {
  return publicId.slice(publicId.indexOf("_") + 1);
}

describe("config publish e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({
      DATABASE_URL: requireUrl(urls, "s4_app"),
      LOCAL_KMS_KEY: CREDENTIAL_KEY.toString("base64"),
    })
    .build();
  let admin: PrismaClient;
  let redis: IStartedRedis;
  let store: Redis;
  let certificate: ITestCertificate;
  let originalCertificates: string[];
  let app: NestFastifyApplication;
  let world: WorkspaceWorld;
  let server: FakeMcpServer;
  let logs: CapturedLogDestination;
  let publisher: INestApplicationContext | null = null;

  beforeAll(async () => {
    admin = createPrismaClient(adminUrl);
    redis = await startRedis();
    store = await clientFor(redis.adminUrl);
    certificate = createTestCertificate([MCP_HOST]);
    originalCertificates = getCACertificates("default");
    // Security: the transport has no CA option, so the test trusts its certificate process-wide.
    setDefaultCACertificates([...originalCertificates, certificate.cert]);
  });

  afterAll(async () => {
    setDefaultCACertificates(originalCertificates);
    store.disconnect();
    await admin.$disconnect();
    await redis.stop();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    await store.flushall();
    logs = new CapturedLogDestination();
    app = await withFakeUpstreamNetwork(() =>
      aTestApp().withConfig(config).withLogDestination(logs).build(),
    );
    world = new WorkspaceWorld(app, admin, config);
    server = await FakeMcpServer.start({
      ...certificate,
      transport: "streamable_http",
      pages: [
        [{ name: "search", description: DESCRIPTION_MARKER, inputSchema: { type: "object" } }],
      ],
    });
    await startPublisher();
  });

  afterEach(async () => {
    await stopPublisher();
    await Promise.all([app.close(), server.close()]);
  });

  async function startPublisher(): Promise<void> {
    const control = new URL(redis.s4ControlUrl);
    const publisherConfig = aConfigPublisherConfig()
      .with({
        CONFIG_PUBLISHER_DATABASE_URL: requireUrl(urls, "s4_publisher"),
        REDIS_URL: `redis://${control.host}`,
        REDIS_USERNAME: control.username,
        REDIS_PASSWORD: control.password,
        LOCAL_KMS_KEY: CREDENTIAL_KEY.toString("base64"),
        GATEWAY_LOCAL_KMS_KEY: GATEWAY_KEY.toString("base64"),
        GATEWAY_LOCAL_KMS_KEY_ID: GATEWAY_KEY_ID,
      })
      .build();
    publisher = await createConfigPublisher(publisherConfig, { logDestination: logs });
  }

  async function stopPublisher(): Promise<void> {
    await publisher?.close();
    publisher = null;
  }

  async function newScene(): Promise<IScene> {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const agent = await createAgent(world, owner, workspace);
    const credentialValue = `token-${randomUUID()}-Zq9X`;
    const upstream = await addUpstream(
      world,
      owner,
      workspace,
      bearerUpstreamInput({
        baseUrl: `https://${MCP_HOST}:${String(server.port)}/mcp`,
        credential: { secret: credentialValue },
      }),
    );
    return { owner, workspace, agent, upstream, credentialValue };
  }

  /** What a gateway holds now: follows the pointer and checks the hash, as S1 will. */
  async function gatewayConfig(workspace: IWorkspaceBody): Promise<WorkspaceConfig | null> {
    const prefix = `cfg:v1:{${uuidOf(workspace.id)}}`;
    const current = await store.hgetall(`${prefix}:current`);
    if (current["config_version"] === undefined) {
      return null;
    }
    const bytes = await store.getBuffer(`${prefix}:bundle:${current["config_version"]}`);
    if (bytes === null) {
      throw new Error("the pointer names a missing bundle");
    }
    expect(Buffer.from(sha256(bytes)).toString("hex")).toBe(current["bundle_hash"]);
    return decodeWorkspaceConfig(bytes);
  }

  async function indexedAgents(): Promise<Record<string, string | null>> {
    const names = await store.keys(`${INDEX_PREFIX}*`);
    const entries = await Promise.all(
      names.map(async (name): Promise<[string, string | null]> => [
        name.slice(INDEX_PREFIX.length),
        await store.hget(name, "agent_id"),
      ]),
    );
    return Object.fromEntries(entries);
  }

  async function publishedKeyHashes(scene: IScene): Promise<string[]> {
    const agents = (await gatewayConfig(scene.workspace))?.agents ?? [];
    return agents.flatMap((agent) => agent.keys.map((key) => key.keyHash.toString("hex")));
  }

  async function publishedTool(scene: IScene): Promise<Tool | undefined> {
    const upstreams = (await gatewayConfig(scene.workspace))?.upstreams ?? [];
    return upstreams.flatMap((upstream) => upstream.tools).find((tool) => tool.name === "search");
  }

  async function newPublishedKey(scene: IScene): Promise<{ key: ICreatedKeyBody; hash: string }> {
    const key = await createKey(world, scene.owner, scene.workspace, scene.agent);
    await expect.poll(() => publishedKeyHashes(scene), WAIT).toHaveLength(1);
    const [hash = ""] = await publishedKeyHashes(scene);
    return { key, hash };
  }

  async function syncedTool(scene: IScene): Promise<IToolBody> {
    const { owner, workspace, upstream } = scene;
    const ws = `/workspaces/${workspace.id}`;
    const synced = await call(world, owner, "POST", `${ws}/upstreams/${upstream.id}/sync-tools`);
    expect(synced.statusCode).toBe(200);
    const [tool] = pageOf<IToolBody>(await call(world, owner, "GET", `${ws}/tools`)).data;
    if (tool === undefined) {
      throw new Error("test setup: the sync found no tool");
    }
    return tool;
  }

  async function approve(scene: IScene, tool: IToolBody): Promise<void> {
    const response = await call(
      world,
      scene.owner,
      "POST",
      `/workspaces/${scene.workspace.id}/tools/${tool.id}/fingerprints/${tool.currentFingerprintId}/approve`,
    );
    expect(response.statusCode).toBe(200);
  }

  it("creating a key puts its keyidx and a bundle containing its hash in Redis; revoking it removes the keyidx", async () => {
    const scene = await newScene();
    const { key, hash } = await newPublishedKey(scene);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await indexedAgents()).toEqual({ [hash]: uuidOf(scene.agent.id) });

    const revoked = await call(
      world,
      scene.owner,
      "POST",
      `/workspaces/${scene.workspace.id}/keys/${key.id}/revoke`,
      { reason: "compromised" },
    );
    expect(revoked.statusCode).toBe(200);

    await expect.poll(indexedAgents, WAIT).toEqual({});
    await expect.poll(() => publishedKeyHashes(scene), WAIT).toEqual([]);
  });

  it("archiving an agent removes its keys and takes it out of the bundle", async () => {
    const scene = await newScene();
    await newPublishedKey(scene);

    const archived = await call(
      world,
      scene.owner,
      "DELETE",
      `/workspaces/${scene.workspace.id}/agents/${scene.agent.id}`,
    );
    expect(archived.statusCode).toBe(200);

    await expect.poll(indexedAgents, WAIT).toEqual({});
    await expect.poll(async () => (await gatewayConfig(scene.workspace))?.agents, WAIT).toEqual([]);
  });

  it("a paused agent is published as paused", async () => {
    const scene = await newScene();

    const paused = await call(
      world,
      scene.owner,
      "PATCH",
      `/workspaces/${scene.workspace.id}/agents/${scene.agent.id}`,
      { status: "paused", version: scene.agent.version },
    );
    expect(paused.statusCode).toBe(200);

    await expect
      .poll(async () => (await gatewayConfig(scene.workspace))?.agents[0]?.status, WAIT)
      .toBe(AgentStatus.AGENT_STATUS_PAUSED);
  });

  it("a synced tool appears HELD in the bundle; after approval it is ACTIVE with the approved hashes", async () => {
    const scene = await newScene();
    const tool = await syncedTool(scene);

    await expect
      .poll(async () => (await publishedTool(scene))?.status, WAIT)
      .toBe(ToolStatus.TOOL_STATUS_HELD);
    expect((await publishedTool(scene))?.approvedDescriptionHash).toHaveLength(0);

    await approve(scene, tool);

    await expect
      .poll(async () => (await publishedTool(scene))?.status, WAIT)
      .toBe(ToolStatus.TOOL_STATUS_ACTIVE);
    const [fingerprint] = await admin.$queryRaw<{ description: string; schema: string }[]>`
      SELECT encode(description_hash, 'hex') AS description, encode(schema_hash, 'hex') AS schema
      FROM tool_fingerprints`;
    const published = await publishedTool(scene);
    expect(published?.approvedDescriptionHash.toString("hex")).toBe(fingerprint?.description);
    expect(published?.approvedSchemaHash.toString("hex")).toBe(fingerprint?.schema);
  });

  it("the gateway can open the credential the owner entered", async () => {
    const scene = await newScene();
    await expect
      .poll(async () => (await gatewayConfig(scene.workspace))?.upstreams.length, WAIT)
      .toBe(1);
    const upstream = (await gatewayConfig(scene.workspace))?.upstreams[0];

    expect(upstream?.credentialState).toBe(CredentialState.CREDENTIAL_STATE_SEALED);
    if (upstream?.credential === undefined) {
      throw new Error("the bundle has no credential");
    }
    const binding = `vetoflux:gateway-credential:v1|${uuidOf(scene.workspace.id)}|${uuidOf(scene.upstream.id)}|1`;
    const kek = new LocalKeyEncryptionKey(GATEWAY_KEY_ID, GATEWAY_KEY);
    const opened = await openEnvelope(kek, upstream.credential, binding);
    expect(JSON.parse(new TextDecoder().decode(opened ?? undefined))).toEqual({
      secret: scene.credentialValue,
    });
  });

  it("after FLUSHDB the reconcile job restores current, bundle and keyidx", async () => {
    const scene = await newScene();
    const { hash } = await newPublishedKey(scene);
    // A restart runs the reconcile at once; otherwise the test would wait a whole interval.
    await stopPublisher();
    await store.flushdb();

    await startPublisher();

    await expect.poll(() => publishedKeyHashes(scene), WAIT).toEqual([hash]);
    expect(await indexedAgents()).toEqual({ [hash]: uuidOf(scene.agent.id) });
  });

  it("no cfg:* value and no log line contains a submitted secret", async () => {
    const scene = await newScene();
    const { key } = await newPublishedKey(scene);
    await approve(scene, await syncedTool(scene));
    await expect
      .poll(async () => (await publishedTool(scene))?.status, WAIT)
      .toBe(ToolStatus.TOOL_STATUS_ACTIVE);

    const names = await store.keys("*");
    expect(names.filter((name) => !name.startsWith("cfg:v1:"))).toEqual([]);
    const values = await Promise.all(
      names.map(async (name) =>
        name.includes(":bundle:")
          ? ((await store.getBuffer(name)) ?? Buffer.alloc(0)).toString("latin1")
          : JSON.stringify(await store.hgetall(name)),
      ),
    );
    const stored = [...names, ...values].join("\n");
    const logged = logs.lines().join("\n");
    expect(stored).toContain(scene.agent.name);
    for (const hidden of [scene.credentialValue, key.secret, PASSWORD]) {
      expect(stored).not.toContain(hidden);
      expect(logged).not.toContain(hidden);
    }
    for (const notForGateways of [scene.owner.email, DESCRIPTION_MARKER]) {
      expect(stored).not.toContain(notForGateways);
    }
  });

  it("one workspace's bundle holds nothing of another workspace", async () => {
    const [mine, theirs] = [await newScene(), await newScene()];
    await newPublishedKey(mine);
    await newPublishedKey(theirs);

    const config = await gatewayConfig(mine.workspace);

    expect(config?.agents.map((agent) => agent.id)).toEqual([uuidOf(mine.agent.id)]);
    expect(config?.upstreams.map((upstream) => upstream.id)).toEqual([uuidOf(mine.upstream.id)]);
  });
});
