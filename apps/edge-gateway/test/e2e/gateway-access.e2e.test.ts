import { request as httpRequest } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { AgentStatus, KeyMode, WorkspaceStatus } from "@vetoflux/proto";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { aGrantMessage, anAgentMessage } from "../builders/bundle-message.builder.ts";
import { clientFor } from "../integration/redis-clients.ts";
import {
  aTenant,
  freePort,
  indexKey,
  logLines,
  newAgentKey,
  publish,
  removeKeyFromIndex,
  secrets,
  startGateway,
  stopGateways,
  type IAnswer,
  type ITenant,
  type ITestGateway,
} from "./gateway-fixture.ts";

/** Sends the headers of a 4 MiB body and none of its bytes. */
function announce(url: string, key: string) {
  const headers = {
    "content-type": "application/json",
    "content-length": 4 * 1024 * 1024,
    authorization: `Bearer ${key}`,
    expect: "100-continue",
  };
  const client = httpRequest(url, { method: "POST", agent: false, headers });
  client.on("error", () => undefined);
  const accepted = new Promise((resolve) => client.once("continue", resolve));
  client.flushHeaders();
  return { client, accepted };
}

let redis: IStartedRedis;
let admin: Redis;
let started: Promise<ITestGateway> | undefined;

// Started by the first test that needs it, so a failure to start is reported by each test.
function sharedGateway(): Promise<ITestGateway> {
  started ??= (async () => {
    const gateway = await startGateway({ redisUrl: redis.s1GatewayUrl });
    await gateway.waitUntilReady();
    return gateway;
  })();
  return started;
}

async function published(tenant: ITenant = aTenant()): Promise<ITenant> {
  await publish(admin, tenant);
  return tenant;
}

function expectAuthorized(answer: IAnswer, tenant: ITenant): void {
  expect(answer.status).toBe(200);
  expect(answer.log).toMatchObject({
    workspace_id: tenant.workspaceId,
    agent_id: tenant.agentId,
    upstream_id: tenant.upstreamId,
  });
}

function expectRefused(answer: IAnswer, status: number, code: string): void {
  expect({ status: answer.status, code: answer.code }).toEqual({ status, code });
  expect(answer.log).not.toHaveProperty("agent_id");
  expect(answer.log).not.toHaveProperty("upstream_id");
}

const expectKeyInvalid = (answer: IAnswer): void => {
  expectRefused(answer, 401, "VF_KEY_INVALID");
};
const expectNotGranted = (answer: IAnswer): void => {
  expectRefused(answer, 403, "VF_UPSTREAM_NOT_GRANTED");
};
const expectUnavailable = (answer: IAnswer): void => {
  expectRefused(answer, 503, "VF_GATEWAY_UNAVAILABLE");
};

const withoutRequestId = (answer: IAnswer): string =>
  answer.text.replaceAll(answer.requestId, "<id>");

/** The status of a request whose declared body is never sent. */
function statusWithoutBody(url: string, key: string, contentLength: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const client = httpRequest(url, {
      method: "POST",
      agent: false,
      timeout: 3_000,
      headers: {
        "content-type": "application/json",
        "content-length": contentLength,
        authorization: `Bearer ${key}`,
      },
    });
    client.on("response", (response) => {
      resolve(response.statusCode ?? 0);
      client.destroy();
    });
    client.on("timeout", () => {
      client.destroy(new Error("no answer before the body"));
    });
    client.on("error", reject);
    client.flushHeaders();
  });
}

beforeAll(async () => {
  redis = await startRedis();
  secrets.add(new URL(redis.adminUrl).password);
  admin = await clientFor(redis.adminUrl);
});

afterAll(async () => {
  await stopGateways();
  admin.disconnect();
  await redis.stop();
});

describe("key and access", () => {
  it("answers the same VF_KEY_INVALID for a missing, malformed or unknown key", async () => {
    const gateway = await sharedGateway();
    const tenant = await published();

    const answers = [
      await gateway.call(tenant.upstreamName),
      await gateway.call(tenant.upstreamName, "vf_live_tooshort"),
      await gateway.call(tenant.upstreamName, newAgentKey()),
    ];

    answers.forEach(expectKeyInvalid);
    expect(new Set(answers.map(withoutRequestId)).size).toBe(1);
  });

  it("checks access before reading the body", async () => {
    const gateway = await sharedGateway();

    const status = await statusWithoutBody(`${gateway.url}/mcp/github`, newAgentKey(), 1_000);

    expect(status).toBe(401);
  });

  it("rejects a key that keyidx has but the bundle does not", async () => {
    const gateway = await sharedGateway();
    const tenant = await published();
    const extraKey = newAgentKey();
    await indexKey(admin, extraKey, tenant);

    expectKeyInvalid(await gateway.call(tenant.upstreamName, extraKey));
  });

  it("rejects a live-prefixed key stored as test, and the reverse", async () => {
    const gateway = await sharedGateway();
    const live = await published(aTenant({ keyMode: KeyMode.KEY_MODE_TEST }));
    const test = await published(aTenant({ prefix: "test", keyMode: KeyMode.KEY_MODE_LIVE }));

    expectKeyInvalid(await gateway.call(live.upstreamName, live.key));
    expectKeyInvalid(await gateway.call(test.upstreamName, test.key));
  });

  it("rejects the key of a paused agent and of a suspended workspace", async () => {
    const gateway = await sharedGateway();
    const paused = await published(aTenant({ agent: { status: AgentStatus.AGENT_STATUS_PAUSED } }));
    const suspended = await published(
      aTenant({ header: { status: WorkspaceStatus.WORKSPACE_STATUS_SUSPENDED } }),
    );

    expectKeyInvalid(await gateway.call(paused.upstreamName, paused.key));
    expectKeyInvalid(await gateway.call(suspended.upstreamName, suspended.key));
  });

  it("rejects a key whose index entry points at another workspace", async () => {
    const gateway = await sharedGateway();
    const a = await published();
    const b = await published();
    await indexKey(admin, a.key, { workspaceId: b.workspaceId, agentId: a.agentId });
    const sameAgentId = newAgentKey();
    await indexKey(admin, sameAgentId, { workspaceId: b.workspaceId, agentId: b.agentId });

    expectKeyInvalid(await gateway.call(a.upstreamName, a.key));
    expectKeyInvalid(await gateway.call(b.upstreamName, sameAgentId));
  });

  it("answers the same for an unknown upstream and one that is not granted", async () => {
    const gateway = await sharedGateway();
    const tenant = await published(aTenant({ agent: { grants: [] } }));

    const notGranted = await gateway.call(tenant.upstreamName, tenant.key);
    const unknown = await gateway.call("no-such-upstream", tenant.key);

    expectNotGranted(notGranted);
    expectNotGranted(unknown);
    expect(withoutRequestId(notGranted)).toBe(withoutRequestId(unknown));
  });

  it("never lets an agent of workspace A reach an upstream of workspace B", async () => {
    const gateway = await sharedGateway();
    const b = await published(aTenant({ upstreamName: "only-in-b" }));
    const tenantA = aTenant();
    // Even a grant that names B's upstream id opens nothing in A.
    const grants = [b.upstreamId, tenantA.upstreamId].map((upstreamId) =>
      aGrantMessage({ upstreamId }),
    );
    const keys = tenantA.bundle.agents[0]?.keys ?? [];
    const a = await published({
      ...tenantA,
      bundle: {
        ...tenantA.bundle,
        agents: [anAgentMessage({ id: tenantA.agentId, keys, grants })],
      },
    });
    expectAuthorized(await gateway.call(b.upstreamName, b.key), b);

    expectNotGranted(await gateway.call(b.upstreamName, a.key));
    expectAuthorized(await gateway.call(a.upstreamName, a.key), a);
  });

  it("authorizes a valid live or test key for its granted upstream", async () => {
    const gateway = await sharedGateway();
    const live = await published();
    const test = await published(aTenant({ prefix: "test", keyMode: KeyMode.KEY_MODE_TEST }));

    expectAuthorized(await gateway.call(live.upstreamName, live.key), live);
    expectAuthorized(await gateway.call(test.upstreamName, test.key), test);
  });
});

describe("config that cannot be trusted", () => {
  it("answers 503 for a bundle whose SHA-256 does not match", async () => {
    const gateway = await sharedGateway();
    const tenant = aTenant();
    await publish(admin, tenant, { bundleHash: "0".repeat(64) });

    expectUnavailable(await gateway.call(tenant.upstreamName, tenant.key));
  });

  it("answers 503 for a bundle that belongs to another workspace", async () => {
    const gateway = await sharedGateway();
    const tenant = aTenant({ header: { workspaceId: aTenant().workspaceId } });
    await publish(admin, tenant);

    expectUnavailable(await gateway.call(tenant.upstreamName, tenant.key));
  });
});

describe("protocol and limits", () => {
  it("answers 413 for a body over 4 MiB", async () => {
    const gateway = await sharedGateway();
    const tenant = await published();
    const url = `${gateway.url}/mcp/${tenant.upstreamName}`;

    await expect(statusWithoutBody(url, tenant.key, 4 * 1024 * 1024 + 1)).resolves.toBe(413);
  });

  it("refuses the 41st open request of an agent, before its body is read", async () => {
    const gateway = await sharedGateway();
    const [tenant, other] = [await published(), await published()];
    const { upstreamName, key } = tenant;
    const open = await Promise.all(
      Array.from({ length: 40 }, () => gateway.openRequest(upstreamName, key)),
    );
    try {
      await vi.waitFor(async () => {
        const url = `${gateway.url}/mcp/${upstreamName}`;
        await expect(statusWithoutBody(url, key, 100)).resolves.toBe(503);
      });
      expectAuthorized(await gateway.call(other.upstreamName, other.key), other);

      await expect(open[0]?.finish()).resolves.toBe(200);

      expectAuthorized(await gateway.call(upstreamName, key), tenant);
    } finally {
      open.forEach((request) => {
        request.abort();
      });
    }
  });

  it("lets an agent hold 16 MiB of body bytes and no more", async () => {
    const gateway = await sharedGateway();
    const { upstreamName, key } = await published();
    const open = [];
    try {
      for (let count = 0; count < 3; count += 1) {
        open.push(await gateway.openRequest(upstreamName, key, 4 * 1024 * 1024));
      }
      await expect(gateway.call(upstreamName, key)).resolves.toMatchObject({ status: 200 });

      open.push(await gateway.openRequest(upstreamName, key, 4 * 1024 * 1024));

      await vi.waitFor(async () => {
        await expect(gateway.call(upstreamName, key)).resolves.toMatchObject({ status: 503 });
      });
    } finally {
      open.forEach((request) => {
        request.abort();
      });
    }
  });

  it("is not locked out by idle connections of other workspaces that announce 4 MiB", async () => {
    const gateway = await sharedGateway();
    const [tenant, ...others] = await Promise.all(Array.from({ length: 17 }, () => published()));
    const target = tenant as NonNullable<typeof tenant>;
    const idle = others.flatMap(({ upstreamName, key }) =>
      Array.from({ length: 4 }, () => announce(`${gateway.url}/mcp/${upstreamName}`, key)),
    );
    try {
      await Promise.all(idle.map(({ accepted }) => accepted));

      expectAuthorized(await gateway.call(target.upstreamName, target.key), target);
    } finally {
      idle.forEach(({ client }) => client.destroy());
    }
  });

  it("gives the body bytes back when the client leaves halfway", async () => {
    const gateway = await sharedGateway();
    const [tenant, other] = [await published(), await published()];
    const { upstreamName, key } = tenant;
    const open = await Promise.all(
      Array.from({ length: 4 }, () => gateway.openRequest(upstreamName, key, 4 * 1024 * 1024)),
    );
    try {
      await vi.waitFor(async () => {
        expect((await gateway.call(upstreamName, key)).status).toBe(503);
      });
      expectAuthorized(await gateway.call(other.upstreamName, other.key), other);

      open[0]?.abort();

      await vi.waitFor(async () => {
        expectAuthorized(await gateway.call(upstreamName, key), tenant);
      });
    } finally {
      open.forEach((request) => {
        request.abort();
      });
    }
  });

  it("refuses a request with an Origin header", async () => {
    const gateway = await sharedGateway();
    const tenant = await published();

    const answer = await gateway.call(tenant.upstreamName, tenant.key, {
      origin: "https://page.example.test",
    });

    expectRefused(answer, 403, "VF_FORBIDDEN");
  });

  it.each(["GET", "DELETE"])("answers 405 for %s", async (method) => {
    const gateway = await sharedGateway();

    const response = await fetch(`${gateway.url}/mcp/github`, { method });

    expect(response.status).toBe(405);
  });

  it("answers /readyz 200 once Redis is connected and subscribed", async () => {
    const gateway = await sharedGateway();

    await expect(gateway.health("/readyz")).resolves.toEqual({
      status: 200,
      body: { status: "ready", checks: { redis: "ok", subscription: "ok" } },
    });
    await expect(gateway.health("/healthz")).resolves.toMatchObject({ status: 200 });
  });
});

describe.concurrent("changes and outages over time", () => {
  it("rejects a revoked key within 5 seconds, with no new bundle", async () => {
    const gateway = await sharedGateway();
    const tenant = await published();
    expectAuthorized(await gateway.call(tenant.upstreamName, tenant.key), tenant);

    await removeKeyFromIndex(admin, tenant.key);

    await vi.waitFor(
      async () => {
        expectKeyInvalid(await gateway.call(tenant.upstreamName, tenant.key));
      },
      { timeout: 6_000, interval: 250 },
    );
  });

  it("rejects a key at its expiry time without a new bundle", async () => {
    const gateway = await sharedGateway();
    const expiresAt = new Date(Date.now() + 3_000);
    const tenant = await published(aTenant({ expiresAt }));
    expectAuthorized(await gateway.call(tenant.upstreamName, tenant.key), tenant);

    await vi.waitFor(
      async () => {
        expectKeyInvalid(await gateway.call(tenant.upstreamName, tenant.key));
      },
      { timeout: 4_500, interval: 100 },
    );
    expect(Date.now()).toBeGreaterThanOrEqual(expiresAt.getTime());
  });

  it("applies a removed grant at once when the change message arrives", async () => {
    const gateway = await sharedGateway();
    const tenant = await published(aTenant());
    expectAuthorized(await gateway.call(tenant.upstreamName, tenant.key), tenant);
    const keys = tenant.bundle.agents[0]?.keys ?? [];
    const agents = [anAgentMessage({ id: tenant.agentId, keys, grants: [] })];

    await publish(
      admin,
      { ...tenant, bundle: { ...tenant.bundle, agents } },
      { version: 2n, indexVersion: 1n },
    );

    // Well under the 5 second check, so it is the message that did it.
    await vi.waitFor(
      async () => {
        expectNotGranted(await gateway.call(tenant.upstreamName, tenant.key));
      },
      { timeout: 1_500, interval: 100 },
    );
  });

  it("picks up a new version within 5 seconds when the message is lost", async () => {
    const gateway = await sharedGateway();
    const tenant = await published(aTenant());
    expectAuthorized(await gateway.call(tenant.upstreamName, tenant.key), tenant);
    const keys = tenant.bundle.agents[0]?.keys ?? [];
    const agents = [anAgentMessage({ id: tenant.agentId, keys, grants: [] })];

    await publish(
      admin,
      { ...tenant, bundle: { ...tenant.bundle, agents } },
      { version: 2n, indexVersion: 1n, announce: false },
    );

    await vi.waitFor(
      async () => {
        expectNotGranted(await gateway.call(tenant.upstreamName, tenant.key));
      },
      { timeout: 6_500, interval: 250 },
    );
  });

  it("fails closed when Redis stops, while staying alive", async () => {
    const ownRedis = await startRedis();
    const ownAdmin = await clientFor(ownRedis.adminUrl);
    try {
      secrets.add(new URL(ownRedis.adminUrl).password);
      const tenant = aTenant();
      await publish(ownAdmin, tenant);
      const gateway = await startGateway({ redisUrl: ownRedis.s1GatewayUrl });
      await gateway.waitUntilReady();
      expectAuthorized(await gateway.call(tenant.upstreamName, tenant.key), tenant);

      ownAdmin.disconnect();
      await ownRedis.stop();
      const stoppedAt = Date.now();

      await vi.waitFor(
        async () => {
          expect((await gateway.health("/readyz")).status).toBe(503);
        },
        { timeout: 5_000, interval: 100 },
      );
      await expect(gateway.health("/healthz")).resolves.toMatchObject({ status: 200 });
      // The limit itself is under test: nothing may be served 10 seconds after the last answer.
      await sleep(stoppedAt + 10_500 - Date.now());
      expectUnavailable(await gateway.call(tenant.upstreamName, tenant.key));
      await expect(gateway.health("/healthz")).resolves.toMatchObject({ status: 200 });
      await gateway.stop();
    } finally {
      ownAdmin.disconnect();
      await ownRedis.stop();
    }
  });

  it("starts, refuses and stops cleanly when Redis is unreachable", async () => {
    const redisUrl = `redis://s1_gateway:${"0".repeat(64)}@127.0.0.1:${String(await freePort())}`;
    const gateway = await startGateway({ redisUrl });

    await expect(gateway.health("/healthz")).resolves.toMatchObject({ status: 200 });
    await expect(gateway.health("/readyz")).resolves.toMatchObject({ status: 503 });
    expectUnavailable(await gateway.call("github", newAgentKey()));
    await gateway.stop();
    await expect(fetch(`${gateway.url}/healthz`)).rejects.toThrow();
  });
});

describe("emptied Redis", () => {
  it("answers 503 for a key it knows and 401 for an unknown one", async () => {
    const gateway = await sharedGateway();
    const tenant = await published();
    expectAuthorized(await gateway.call(tenant.upstreamName, tenant.key), tenant);

    await admin.flushall();

    expectKeyInvalid(await gateway.call(tenant.upstreamName, newAgentKey()));
    const seen: number[] = [];
    await vi.waitFor(
      async () => {
        const answer = await gateway.call(tenant.upstreamName, tenant.key);
        seen.push(answer.status);
        expectUnavailable(answer);
      },
      { timeout: 6_500, interval: 250 },
    );
    // A known key must never be told it was revoked.
    expect(seen).not.toContain(401);
  });
});

describe("stopping", () => {
  async function gatewayWithOpenRequest(shutdownGraceMs: number) {
    const gateway = await startGateway({ redisUrl: redis.s1GatewayUrl, shutdownGraceMs });
    await gateway.waitUntilReady();
    const tenant = await published();
    const open = await gateway.openRequest(tenant.upstreamName, tenant.key);
    return { gateway, tenant, open };
  }

  it("refuses new requests while draining and lets the open one finish", async () => {
    const { gateway, tenant, open } = await gatewayWithOpenRequest(20_000);
    let isStopped = false;

    const stopped = gateway.stop().then(() => {
      isStopped = true;
    });
    try {
      await expect(gateway.health("/healthz")).resolves.toEqual({
        status: 503,
        body: { status: "draining" },
      });
      expectUnavailable(await gateway.call(tenant.upstreamName, tenant.key));
      expect(isStopped).toBe(false);

      await expect(open.finish()).resolves.toBe(200);
      expectAuthorized(
        { status: 200, requestId: "", text: "", code: undefined, log: await open.logLine() },
        tenant,
      );
      // Far below the grace time, so the finished request is what ended the wait.
      await vi.waitFor(
        () => {
          expect(isStopped).toBe(true);
        },
        { timeout: 3_000 },
      );
      await stopped;
    } finally {
      open.abort();
    }
  });

  it("does not wait much past the grace time for a request that never finishes", async () => {
    const { gateway, open } = await gatewayWithOpenRequest(2_000);
    try {
      const startedAt = Date.now();

      await gateway.stop();

      const elapsed = Date.now() - startedAt;
      expect(elapsed).toBeGreaterThanOrEqual(1_900);
      expect(elapsed).toBeLessThan(4_000);
    } finally {
      open.abort();
    }
  });
});

describe("logs", () => {
  it("never hold a key, its hash, the pepper, the Redis password or a bearer header", () => {
    expect(logLines.some((line) => line.includes("request completed"))).toBe(true);
    const output = logLines.join("\n");

    const leaked = [...secrets].filter((secret) => output.includes(secret));

    expect(leaked.length).toBe(0);
  });
});
