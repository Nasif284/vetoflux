import { FakeCallBehaviours, FakeMcpBehaviours } from "@vetoflux/testkit/mcp";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Verdicts } from "../../src/domain/enums/verdict.enum.ts";
import { clientFor } from "../integration/redis-clients.ts";
import {
  logLines,
  secrets,
  startGateway,
  stopGateways,
  type IMcpAnswer,
  type ITenant,
  type ITestGateway,
} from "./gateway-fixture.ts";
import {
  ECHO,
  INITIALIZE,
  openSession,
  publishTenant,
  resolveToLoopback,
  rpc,
  startUpstream,
  stopFakeUpstreams,
  trustFakeUpstreams,
  UPSTREAM_TOKEN,
} from "./mcp-fixture.ts";

const CALL = rpc("tools/call", {
  name: "echo",
  arguments: { note: "argument-marker" },
  _meta: { progressToken: "progress-token-marker" },
});
const LABEL = { "x-vetoflux-session": "label-marker" };
// These two end only at the 60 second silence limit; the adapter's own tests cover them.
const SLOW: readonly string[] = [FakeCallBehaviours.SILENT, FakeCallBehaviours.SILENT_STREAM];

let redis: IStartedRedis;
let admin: Redis;
let gateway: ITestGateway;

beforeAll(async () => {
  trustFakeUpstreams();
  redis = await startRedis();
  secrets.add(new URL(redis.adminUrl).password);
  admin = await clientFor(redis.adminUrl);
  gateway = await startGateway({
    redisUrl: redis.s1GatewayUrl,
    edges: {
      resolveHost: resolveToLoopback,
      isAllowedAddress: () => true,
      verdictClient: { evaluate: () => Promise.resolve(Verdicts.ALLOW) },
    },
  });
  await gateway.waitUntilReady();
});

afterAll(async () => {
  await stopGateways();
  await stopFakeUpstreams();
  admin.disconnect();
  await redis.stop();
});

function expectNoSecretIn({ text, headers }: IMcpAnswer, { key }: ITenant): void {
  for (const shown of [text, JSON.stringify([...headers])]) {
    expect(shown).not.toContain(UPSTREAM_TOKEN);
    expect(shown).not.toContain(key);
  }
}

async function useEveryMethod(callBehaviour: string | undefined): Promise<void> {
  const known = Object.values(FakeCallBehaviours).find((name) => name === callBehaviour);
  const server = await startUpstream({
    pages: [[{ ...ECHO, _meta: { note: "meta-marker" } }]],
    ...(known === undefined ? {} : { callBehaviour: known }),
  });
  const tenant = await publishTenant(admin, server);
  const session = await openSession(gateway, tenant);
  Object.values(session).forEach((token) => secrets.add(token));
  const messages = [
    rpc("tools/list"),
    CALL,
    rpc("tools/call", { name: "unknown-tool-marker" }),
    rpc("method-marker"),
    rpc("tools/call", { name: "echo", arguments: { key: tenant.key } }),
    { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } },
  ];
  for (const message of messages) {
    const answer = await gateway.send(tenant, message, { ...session, ...LABEL });
    expectNoSecretIn(answer, tenant);
  }
}

it("no log line holds the key, its hash, the credential, the session token, arguments or results", async () => {
  const behaviours = Object.values(FakeCallBehaviours).filter((name) => !SLOW.includes(name));
  await Promise.all([undefined, ...behaviours].map(useEveryMethod));
  for (const behaviour of [
    FakeMcpBehaviours.UNAUTHORIZED,
    FakeMcpBehaviours.SERVER_ERROR,
    FakeMcpBehaviours.REDIRECT,
  ]) {
    const tenant = await publishTenant(admin, await startUpstream({ behaviour }));
    expectNoSecretIn(await gateway.send(tenant, INITIALIZE), tenant);
  }

  const all = logLines.join("");
  expect(all).toContain("request completed");
  expect(all).toContain("VF_CREDENTIAL_REJECTED");
  const found = [
    ...secrets,
    "-marker",
    "session-1",
    "called echo",
    "made-up upstream error text",
    "mcp.test",
  ].filter((text) => all.includes(text));
  expect(found).toEqual([]);
});
