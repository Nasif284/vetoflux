import { credentials } from "@grpc/grpc-js";
import type { INestApplicationContext } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { sha256 } from "@vetoflux/crypto";
import { decodeWorkspaceConfig, type WorkspaceConfig } from "@vetoflux/proto";
import { PolicyEngineClient, Verdict } from "@vetoflux/proto/policy";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { createConfigPublisher } from "../../src/config-publisher/config-publisher.factory.ts";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfigPublisherConfig } from "../builders/config-publisher-config.builder.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aRuleInput } from "../builders/policy-draft.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { clientFor } from "../integration/config-publish/redis-clients.ts";
import { requireUrl } from "../integration/upstreams/upstreams-seed.ts";
import { call, type AnyMethod } from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import { startPolicyEngine, type IPolicyEngineProcess } from "./fixtures/policy-engine-process.ts";
import { TOOL_NAME, verdictOf } from "./fixtures/policy-verdict.ts";
import {
  dataOf,
  WorkspaceWorld,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

const WAIT = { timeout: 15_000, interval: 25 };
const DELETE_ALL = { query: "DELETE FROM customers" };
const DELETE_ONE = { query: "DELETE FROM customers WHERE id = 7" };
const NO_DELETE_WITHOUT_WHERE = aRuleInput({
  ruleKey: "no-delete-without-where",
  expression: `tool.name == "${TOOL_NAME}" && (!has(args.query) || (sql.statement(args.query) in ["delete", "update"] && !sql.has_where(args.query)))`,
});
const NO_CALL_AT_ALL = aRuleInput({
  ruleKey: "no-call-at-all",
  expression: `tool.name == "${TOOL_NAME}"`,
});

/** The UUID behind a public id such as `ws_…`. */
function uuidOf(publicId: string): string {
  return publicId.slice(publicId.indexOf("_") + 1);
}

describe("a published policy on its way to the gateway", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let redis: IStartedRedis;
  let store: Redis;
  let s2: IPolicyEngineProcess;
  let client: PolicyEngineClient;
  let app: NestFastifyApplication;
  let publisher: INestApplicationContext;
  let world: WorkspaceWorld;
  let owner: ITestUser;
  let workspace: IWorkspaceBody;

  beforeAll(async () => {
    admin = createPrismaClient(adminUrl);
    [redis, s2] = await Promise.all([startRedis(), startPolicyEngine()]);
    store = await clientFor(redis.adminUrl);
    client = new PolicyEngineClient(s2.address, credentials.createInsecure());
  });

  afterAll(async () => {
    client.close();
    store.disconnect();
    await Promise.all([s2.stop(), redis.stop(), admin.$disconnect()]);
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    await store.flushall();
    const config = aConfig()
      .with({ DATABASE_URL: requireUrl(urls, "s4_app"), POLICY_ENGINE_ADDRESS: s2.address })
      .build();
    const logs = new CapturedLogDestination();
    app = await aTestApp().withConfig(config).withLogDestination(logs).build();
    world = new WorkspaceWorld(app, admin, config);
    owner = await world.signUp();
    workspace = await world.createWorkspace(owner);
    const control = new URL(redis.s4ControlUrl);
    const publisherConfig = aConfigPublisherConfig()
      .with({
        CONFIG_PUBLISHER_DATABASE_URL: requireUrl(urls, "s4_publisher"),
        REDIS_URL: `redis://${control.host}`,
        REDIS_USERNAME: control.username,
        REDIS_PASSWORD: control.password,
      })
      .build();
    publisher = await createConfigPublisher(publisherConfig, { logDestination: logs });
  });

  afterEach(async () => {
    await Promise.all([publisher.close(), app.close()]);
  });

  async function send<T>(method: AnyMethod, path: string, payload?: object): Promise<T> {
    const url = `/workspaces/${workspace.id}/policies/draft${path}`;
    const response = await call(world, owner, method, url, payload);
    expect(response.statusCode, response.body).toBeLessThan(300);
    return dataOf<T>(response);
  }

  async function publishPolicy(rules: readonly object[]): Promise<string> {
    const created = await send<{ version: number }>("POST", "", {});
    const draft = { version: created.version, rules };
    const { version } = await send<{ version: number }>("PUT", "", draft);
    await send("POST", "/validate");
    const payload = { version, changeNote: "End to end" };
    return uuidOf((await send<{ id: string }>("POST", "/publish", payload)).id);
  }

  /** What a gateway holds now: follows the pointer and checks the hash, as S1 does. */
  async function gatewayConfig(): Promise<WorkspaceConfig | null> {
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

  async function configWith(versionId: string): Promise<WorkspaceConfig> {
    await expect
      .poll(async () => (await gatewayConfig())?.header?.policyVersionId, WAIT)
      .toBe(versionId);
    const config = await gatewayConfig();
    if (config === null) {
      throw new Error("the config disappeared from Redis");
    }
    return config;
  }

  function verdictFor(config: WorkspaceConfig, args: object): Promise<Verdict> {
    return verdictOf(client, {
      workspaceId: uuidOf(workspace.id),
      policyVersionId: config.header?.policyVersionId ?? "",
      bundle: Buffer.from(config.policyBundle),
      bundleHash: Buffer.from(config.header?.policyBundleHash ?? []),
      args,
    });
  }

  it("the bundle in Redis holds exactly the validated bytes, and a real S2 blocks a DELETE without WHERE with them", async () => {
    const versionId = await publishPolicy([NO_DELETE_WITHOUT_WHERE]);

    const config = await configWith(versionId);

    const stored = await admin.policyVersion.findUniqueOrThrow({ where: { id: versionId } });
    expect(Buffer.from(config.policyBundle)).toEqual(Buffer.from(stored.compiledBundle ?? []));
    expect(config.policyBundle.length).toBeGreaterThan(0);
    expect(Buffer.from(config.header?.policyBundleHash ?? [])).toEqual(
      Buffer.from(sha256(config.policyBundle)),
    );
    expect(await verdictFor(config, DELETE_ALL)).toBe(Verdict.VERDICT_BLOCK);
    expect(await verdictFor(config, DELETE_ONE)).toBe(Verdict.VERDICT_ALLOW);
  });

  it("the next publish replaces the bytes, and S2 decides by the new rules", async () => {
    await configWith(await publishPolicy([NO_DELETE_WITHOUT_WHERE]));

    const config = await configWith(await publishPolicy([NO_CALL_AT_ALL]));

    expect(await verdictFor(config, DELETE_ONE)).toBe(Verdict.VERDICT_BLOCK);
  });
});
