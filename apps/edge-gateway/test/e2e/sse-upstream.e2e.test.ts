import { Transport } from "@vetoflux/proto";
import {
  FakeCallBehaviours,
  type FakeMcpServer,
  type IFakeMcpServerOptions,
} from "@vetoflux/testkit/mcp";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Verdicts, type Verdict } from "../../src/domain/enums/verdict.enum.ts";
import { clientFor } from "../integration/redis-clients.ts";
import { startGateway, stopGateways, type ITenant, type ITestGateway } from "./gateway-fixture.ts";
import {
  CALL,
  INITIALIZE,
  messagesOf,
  methodsSeenBy,
  openSession,
  publishTenant,
  resolveToLoopback,
  rpc,
  startUpstream,
  stopFakeUpstreams,
  trustFakeUpstreams,
  UPSTREAM_TOKEN,
} from "./mcp-fixture.ts";

const LOCAL = { resolveHost: resolveToLoopback, isAllowedAddress: () => true };
// The first entry is the GET that opens the stream; it has no JSON-RPC method.
const HANDSHAKE = [undefined, "initialize", "notifications/initialized"];

let redis: IStartedRedis;
let admin: Redis;
let gateway: ITestGateway;
let verdict: Verdict;

beforeAll(async () => {
  trustFakeUpstreams();
  redis = await startRedis();
  admin = await clientFor(redis.adminUrl);
  gateway = await startGateway({
    redisUrl: redis.s1GatewayUrl,
    edges: { ...LOCAL, verdictClient: { evaluate: () => Promise.resolve(verdict) } },
  });
  await gateway.waitUntilReady();
});

afterAll(async () => {
  await stopGateways();
  await stopFakeUpstreams();
  admin.disconnect();
  await redis.stop();
});

beforeEach(() => {
  verdict = Verdicts.ALLOW;
});

async function startSse(
  options: Partial<IFakeMcpServerOptions> = {},
): Promise<{ server: FakeMcpServer; tenant: ITenant }> {
  const server = await startUpstream({ ...options, transport: "sse" });
  const tenant = await publishTenant(admin, server, {
    upstream: { transport: Transport.TRANSPORT_SSE },
  });
  return { server, tenant };
}

const callsSeenBy = (server: FakeMcpServer): number =>
  methodsSeenBy(server).filter((method) => method === "tools/call").length;

describe("an SSE upstream", () => {
  it("opens, lists and calls, with an upstream session of its own for each request", async () => {
    const { server, tenant } = await startSse();

    const opened = await gateway.send(tenant, INITIALIZE);
    expect(messagesOf(opened)).toMatchObject([{ result: { protocolVersion: "2025-06-18" } }]);
    const session = { "mcp-session-id": opened.headers.get("mcp-session-id") ?? "" };
    const listed = await gateway.send(tenant, rpc("tools/list"), session);
    expect(messagesOf(listed)).toMatchObject([{ result: { tools: [{ name: "echo" }] } }]);
    const called = await gateway.send(tenant, CALL, session);

    expect(called.headers.get("content-type")).toBe("text/event-stream");
    expect(messagesOf(called)).toEqual([
      { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "called echo" }] } },
    ]);
    expect(methodsSeenBy(server)).toEqual([
      ...HANDSHAKE,
      ...HANDSHAKE,
      "tools/list",
      ...HANDSHAKE,
      "tools/call",
    ]);
    for (const { headers } of server.requests) {
      expect(headers.authorization).toBe(`Bearer ${UPSTREAM_TOKEN}`);
    }
    expect(JSON.stringify(server.requests)).not.toContain(tenant.key);
  });

  it("the production wiring forwards no tools/call", async () => {
    const { server, tenant } = await startSse();
    const production = await startGateway({ redisUrl: redis.s1GatewayUrl, edges: LOCAL });
    await production.waitUntilReady();

    const answer = await production.send(tenant, CALL, await openSession(production, tenant));

    expect(answer.status).toBe(503);
    expect(callsSeenBy(server)).toBe(0);
  });

  it("starts no handshake for a call whose verdict is block", async () => {
    const { server, tenant } = await startSse();
    const session = await openSession(gateway, tenant);
    await gateway.send(tenant, rpc("tools/list"), session);
    const seenBefore = server.requests.length;
    verdict = Verdicts.BLOCK;

    const answer = await gateway.send(tenant, CALL, session);

    expect(messagesOf(answer)).toMatchObject([{ error: { code: -32001 } }]);
    expect(server.requests).toHaveLength(seenBefore);
  });

  it.each([
    [FakeCallBehaviours.CUT_STREAM, -32009],
    [FakeCallBehaviours.STREAM_ENDS_EARLY, -32009],
    [FakeCallBehaviours.CREDENTIAL_ECHO, -32010],
    [FakeCallBehaviours.UNAUTHORIZED, -32011],
  ])("never retries a tools/call after %s, nor tells the agent to", async (behaviour, code) => {
    const { server, tenant } = await startSse({ callBehaviour: behaviour });

    const answer = await gateway.send(tenant, CALL, await openSession(gateway, tenant));

    expect(answer.status).toBe(200);
    expect(messagesOf(answer).at(-1)).toMatchObject({
      id: 1,
      error: { code, data: { retryable: false } },
    });
    expect(callsSeenBy(server)).toBe(1);
  });

  it("accepts a cancellation and contacts nothing", async () => {
    const { server, tenant } = await startSse();
    const session = await openSession(gateway, tenant);
    const seenBefore = server.requests.length;
    const params = { requestId: CALL.id };
    const cancellation = { jsonrpc: "2.0", method: "notifications/cancelled", params };

    expect((await gateway.send(tenant, cancellation, session)).status).toBe(202);
    expect(server.requests).toHaveLength(seenBefore);
  });

  it("closes the upstream stream when the agent disconnects during a call", async () => {
    const { server, tenant } = await startSse({ callBehaviour: FakeCallBehaviours.SILENT_STREAM });
    const session = await openSession(gateway, tenant);
    const agent = new AbortController();
    const response = await fetch(`${gateway.url}/mcp/${tenant.upstreamName}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tenant.key}`,
        ...session,
      },
      body: JSON.stringify(CALL),
      signal: agent.signal,
    });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    await expect.poll(() => callsSeenBy(server)).toBe(1);

    agent.abort();

    await expect.poll(() => server.abandonedCalls).toBe(1);
  });
});
