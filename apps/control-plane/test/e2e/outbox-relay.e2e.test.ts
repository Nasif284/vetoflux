import { getCACertificates, setDefaultCACertificates } from "node:tls";
import type { INestApplicationContext } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { CONFIG_CHANGES_TOPIC, TOOL_CHANGES_TOPIC, ToolChangeType } from "@vetoflux/events";
import { startKafka, type IStartedKafka } from "@vetoflux/testkit/kafka";
import { createTestCertificate, FakeMcpServer, type ITestCertificate } from "@vetoflux/testkit/mcp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createOutboxRelay } from "../../src/outbox-relay/outbox-relay.factory.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { anOutboxRelayConfig } from "../builders/outbox-relay-config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { readEnvelopes } from "../integration/event-relay/kafka-reader.ts";
import { requireUrl } from "../integration/upstreams/upstreams-seed.ts";
import {
  addUpstream,
  bearerUpstreamInput,
  call,
  createAgent,
  createKey,
  type IAgentBody,
  type IUpstreamBody,
} from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import { MCP_HOST, withFakeUpstreamNetwork } from "./fixtures/upstream-transport.override.ts";
import {
  WorkspaceWorld,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

const WAIT = { timeout: 20_000, interval: 50 };
const CLIENT_IP = "127.0.0.1";
const KEY_REVOKED = "key.revoked";
const KAFKA_USERNAME = "made-up-kafka-user";
const KAFKA_PASSWORD = "made-up-kafka-password";

interface IScene {
  owner: ITestUser;
  workspace: IWorkspaceBody;
  agent: IAgentBody;
  upstream: IUpstreamBody;
}

interface IOutboxRow {
  id: string;
  eventType: string;
  payload: Uint8Array;
}

/** The UUID behind a public id such as `ws_…`. */
function uuidOf(publicId: string): string {
  return publicId.slice(publicId.indexOf("_") + 1);
}

describe("outbox relay e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  let admin: PrismaClient;
  let kafka: IStartedKafka;
  let certificate: ITestCertificate;
  let originalCertificates: string[];
  let app: NestFastifyApplication;
  let world: WorkspaceWorld;
  let server: FakeMcpServer;
  let logs: CapturedLogDestination;
  let relay: INestApplicationContext | null = null;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    certificate = createTestCertificate([MCP_HOST]);
    originalCertificates = getCACertificates("default");
    // Security: the transport has no CA option, so the test trusts its certificate process-wide.
    setDefaultCACertificates([...originalCertificates, certificate.cert]);
  });

  afterAll(async () => {
    setDefaultCACertificates(originalCertificates);
    await admin.$disconnect();
  });

  // Each test needs empty topics, and the topic names are fixed.
  beforeEach(async () => {
    kafka = await startKafka();
    await kafka.createTopic(CONFIG_CHANGES_TOPIC, { partitions: 3 });
    await kafka.createTopic(TOOL_CHANGES_TOPIC, { partitions: 3 });
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    logs = new CapturedLogDestination();
    app = await withFakeUpstreamNetwork(() => aTestApp().withConfig(config).build());
    world = new WorkspaceWorld(app, admin, config);
    server = await FakeMcpServer.start({
      ...certificate,
      transport: "streamable_http",
      pages: [
        ["read_file", "write_file", "search"].map((name) => ({
          name,
          description: `made-up ${name}`,
          inputSchema: { type: "object" },
        })),
      ],
    });
    relay = await startRelay();
  });

  afterEach(async () => {
    await relay?.close();
    relay = null;
    await Promise.all([app.close(), server.close(), kafka.stop()]);
  });

  function startRelay(overrides: Record<string, string> = {}): Promise<INestApplicationContext> {
    const relayConfig = anOutboxRelayConfig()
      .with({
        OUTBOX_RELAY_DATABASE_URL: requireUrl(urls, "s4_relay"),
        KAFKA_BROKERS: kafka.bootstrapServer,
        KAFKA_DELIVERY_TIMEOUT_MS: "2000",
        ...overrides,
      })
      .build();
    return createOutboxRelay(relayConfig, { logDestination: logs });
  }

  async function newScene(): Promise<IScene> {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const agent = await createAgent(world, owner, workspace);
    const upstream = await addUpstream(
      world,
      owner,
      workspace,
      bearerUpstreamInput({ baseUrl: `https://${MCP_HOST}:${String(server.port)}/mcp` }),
    );
    return { owner, workspace, agent, upstream };
  }

  async function revokeNewKey({ owner, workspace, agent }: IScene): Promise<string> {
    const key = await createKey(world, owner, workspace, agent);
    const revoked = await call(
      world,
      owner,
      "POST",
      `/workspaces/${workspace.id}/keys/${key.id}/revoke`,
      { reason: "compromised" },
    );
    expect(revoked.statusCode).toBe(200);
    return key.id;
  }

  function outboxRows(topic: string): Promise<IOutboxRow[]> {
    return admin.$queryRaw<IOutboxRow[]>`
      SELECT id::text AS id, event_type AS "eventType", payload FROM outbox_events
      WHERE topic = ${topic} ORDER BY seq`;
  }

  async function unsentCount(): Promise<number> {
    const rows = await admin.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM outbox_events WHERE published_at IS NULL`;
    return Number(rows[0]?.n ?? -1n);
  }

  /** Everything the topic holds once the relay has sent every event. */
  async function delivered(topic: string) {
    await expect.poll(unsentCount, WAIT).toBe(0);
    return readEnvelopes(kafka.bootstrapServer, topic, (await outboxRows(topic)).length);
  }

  it("revoking a key through the API delivers key.revoked with the right workspace, actor and config_version", async () => {
    const scene = await newScene();
    const keyId = await revokeNewKey(scene);

    const envelopes = await delivered(CONFIG_CHANGES_TOPIC);

    const revoked = envelopes.filter((envelope) => envelope.eventType === KEY_REVOKED);
    expect(revoked).toHaveLength(1);
    const [version] = await admin.$queryRaw<{ current: bigint }[]>`
      SELECT config_version AS current FROM workspaces
      WHERE id = ${uuidOf(scene.workspace.id)}::uuid`;
    const [owner] = await admin.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM users WHERE email::text = ${scene.owner.email}`;
    expect(revoked[0]).toMatchObject({
      workspaceId: uuidOf(scene.workspace.id),
      schemaVersion: 1,
      producer: { service: "control-plane" },
      configChanged: {
        changeType: KEY_REVOKED,
        entityId: uuidOf(keyId),
        actorUserId: owner?.id,
        configVersion: version?.current,
      },
    });
  });

  it("a tool sync delivers one tool.discovered per tool", async () => {
    const { owner, workspace, upstream } = await newScene();

    const synced = await call(
      world,
      owner,
      "POST",
      `/workspaces/${workspace.id}/upstreams/${upstream.id}/sync-tools`,
    );
    expect(synced.statusCode).toBe(200);

    const envelopes = await delivered(TOOL_CHANGES_TOPIC);
    expect(envelopes.map((envelope) => envelope.eventType)).toEqual(
      Array.from({ length: 3 }, () => "tool.discovered"),
    );
    expect(envelopes.map((envelope) => envelope.toolChanged?.toolName).sort()).toEqual([
      "read_file",
      "search",
      "write_file",
    ]);
    for (const envelope of envelopes) {
      expect(envelope.workspaceId).toBe(uuidOf(workspace.id));
      expect(envelope.toolChanged?.changeType).toBe(ToolChangeType.TOOL_CHANGE_TYPE_DISCOVERED);
    }
  });

  it("events written while Kafka is down arrive in order once it is back", async () => {
    const scene = await newScene();
    await expect.poll(unsentCount, WAIT).toBe(0);
    await kafka.disconnect();

    await revokeNewKey(scene);
    await revokeNewKey(scene);
    await expect
      .poll(() => logs.lines().join(""), WAIT)
      .toContain("Event could not be sent to Kafka");
    expect(await unsentCount()).toBe(4);
    await kafka.reconnect();

    const envelopes = await delivered(CONFIG_CHANGES_TOPIC);
    const written = (await outboxRows(CONFIG_CHANGES_TOPIC)).map((row) => row.id);
    expect([...new Set(envelopes.map((envelope) => envelope.eventId))]).toEqual(written);
  });

  it("log scan: no payload, summary, actor IP or Kafka password in any log line", async () => {
    const scene = await newScene();
    await revokeNewKey(scene);
    await kafka.disconnect();
    await revokeNewKey(scene);
    await expect
      .poll(() => logs.lines().join(""), WAIT)
      .toContain("Event could not be sent to Kafka");
    // This broker speaks no TLS, so a relay with a login cannot connect and logs why.
    const withLogin = await startRelay({
      KAFKA_SECURITY: "sasl_ssl",
      KAFKA_SASL_USERNAME: KAFKA_USERNAME,
      KAFKA_SASL_PASSWORD: KAFKA_PASSWORD,
    });
    await withLogin.close();
    await kafka.reconnect();
    const envelopes = await delivered(CONFIG_CHANGES_TOPIC);
    const rows = await outboxRows(CONFIG_CHANGES_TOPIC);

    const logged = logs.lines().join("\n");
    expect(logged).toContain("Events sent to Kafka");
    expect(logged).toContain("Kafka is not reachable yet");
    const relayPassword = new URL(requireUrl(urls, "s4_relay")).password;
    const summaries = envelopes.map((envelope) => envelope.configChanged?.summary ?? "");
    expect(summaries.every((summary) => summary !== "")).toBe(true);
    expect(envelopes.map((envelope) => envelope.configChanged?.actorIp)).toContain(CLIENT_IP);
    const hidden = [
      CLIENT_IP,
      scene.owner.email,
      scene.agent.name,
      relayPassword,
      KAFKA_USERNAME,
      KAFKA_PASSWORD,
      ...summaries,
      ...rows.flatMap(({ payload }) => {
        const bytes = Buffer.from(payload);
        return [bytes.toString("base64"), bytes.toString("hex"), bytes.toJSON().data.join(",")];
      }),
    ];
    for (const value of hidden) {
      expect(logged).not.toContain(value);
    }
  });
});
