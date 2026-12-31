import { AuthType, CredentialState, ToolStatus } from "@vetoflux/proto";
import { FakeMcpBehaviours, type FakeMcpAnswerMode } from "@vetoflux/testkit/mcp";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { clientFor } from "../integration/redis-clients.ts";
import {
  publish,
  sealCredential,
  startGateway,
  stopGateways,
  type ITestGateway,
} from "./gateway-fixture.ts";
import {
  approvedTool,
  baseUrlOf,
  ECHO,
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
  withUpstream,
} from "./mcp-fixture.ts";

const PING = rpc("ping");
const ANSWER_MODES: FakeMcpAnswerMode[] = ["json", "event_stream"];

let redis: IStartedRedis;
let admin: Redis;
let gateway: ITestGateway;

beforeAll(async () => {
  trustFakeUpstreams();
  redis = await startRedis();
  admin = await clientFor(redis.adminUrl);
  gateway = await startGateway({
    redisUrl: redis.s1GatewayUrl,
    edges: { resolveHost: resolveToLoopback, isAllowedAddress: () => true },
  });
  await gateway.waitUntilReady();
});

afterAll(async () => {
  await stopGateways();
  await stopFakeUpstreams();
  admin.disconnect();
  await redis.stop();
});

describe("an MCP session", () => {
  it.each(ANSWER_MODES)("opens, pings and lists over %s answers", async (answerAs) => {
    const server = await startUpstream({ answerAs });
    const tenant = await publishTenant(admin, server);

    const opened = await gateway.send(tenant, INITIALIZE);
    expect(opened.status).toBe(200);
    expect(messagesOf(opened)).toEqual([
      {
        jsonrpc: "2.0",
        id: 1,
        result: {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "vetoflux-gateway", version: "1" },
        },
      },
    ]);
    const token = opened.headers.get("mcp-session-id") ?? "";
    expect(token).not.toContain("session-1");
    const session = { "mcp-session-id": token };

    const initialized = { jsonrpc: "2.0", method: "notifications/initialized" };
    expect((await gateway.send(tenant, initialized, session)).status).toBe(202);
    expect(messagesOf(await gateway.send(tenant, PING, session))).toEqual([
      { jsonrpc: "2.0", id: 1, result: {} },
    ]);
    const listed = messagesOf(await gateway.send(tenant, rpc("tools/list"), session));
    expect(listed).toMatchObject([{ result: { tools: [{ name: "echo" }] } }]);

    expect(methodsSeenBy(server)).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/list",
    ]);
    for (const { headers } of server.requests) {
      expect(headers.authorization).toBe(`Bearer ${UPSTREAM_TOKEN}`);
    }
  });

  it("tools/list leaves out held, disabled, changed and unknown tools, and _meta", async () => {
    const tool = (name: string) => ({ name, description: name, inputSchema: { type: "object" } });
    const open = { ...tool("open"), annotations: { readOnlyHint: true } };
    const server = await startUpstream({
      pages: [
        [
          { ...open, _meta: { note: "unreviewed text" } },
          tool("held"),
          tool("disabled"),
          { ...tool("changed"), description: "now does something else" },
          tool("unknown"),
        ],
      ],
    });
    const tenant = await publishTenant(admin, server, {
      upstream: {
        tools: [
          approvedTool(open),
          approvedTool(tool("held"), { status: ToolStatus.TOOL_STATUS_HELD }),
          approvedTool(tool("disabled"), { status: ToolStatus.TOOL_STATUS_DISABLED }),
          approvedTool(tool("changed")),
        ],
      },
    });
    const session = await openSession(gateway, tenant);

    const answer = await gateway.send(tenant, rpc("tools/list"), session);

    expect(messagesOf(answer)).toEqual([{ jsonrpc: "2.0", id: 1, result: { tools: [open] } }]);
  });

  it("pages with its own cursors, and refuses one it did not make for this session", async () => {
    const second = { ...ECHO, name: "second" };
    const server = await startUpstream({ pages: [[ECHO], [second]] });
    const tools = [approvedTool(ECHO), approvedTool(second)];
    const tenant = await publishTenant(admin, server, { upstream: { tools } });
    const session = await openSession(gateway, tenant);
    const [first] = messagesOf(await gateway.send(tenant, rpc("tools/list"), session));
    const { nextCursor } = first?.["result"] as { nextCursor: string };
    expect(nextCursor).not.toContain("page-2");
    const next = rpc("tools/list", { cursor: nextCursor }, 2);

    expect(messagesOf(await gateway.send(tenant, next, session))).toMatchObject([
      { id: 2, result: { tools: [{ name: "second" }] } },
    ]);

    const otherSession = await openSession(gateway, tenant);
    const seenBefore = server.requests.length;
    expect((await gateway.send(tenant, next, otherSession)).status).toBe(400);
    const madeUp = rpc("tools/list", { cursor: "page-2" }, 3);
    expect((await gateway.send(tenant, madeUp, session)).status).toBe(400);
    expect(server.requests).toHaveLength(seenBefore);
  });

  it("answers 404 for a session token of another agent or upstream", async () => {
    const server = await startUpstream();
    const a = await publishTenant(admin, server);
    const b = await publishTenant(admin, server);
    const sessionOfA = await openSession(gateway, a);

    expect((await gateway.send(b, PING, sessionOfA)).status).toBe(404);
    expect((await gateway.send(b, rpc("tools/list"), sessionOfA)).status).toBe(404);
    expect((await gateway.send(a, PING, sessionOfA)).status).toBe(200);
  });

  it("answers 404 for a session token of an old base URL", async () => {
    const tenant = await publishTenant(admin, await startUpstream());
    const session = await openSession(gateway, tenant);
    const moved = withUpstream(tenant, { baseUrl: baseUrlOf(await startUpstream()) });

    await publish(admin, moved, { version: 2n });

    await vi.waitFor(async () => {
      expect((await gateway.send(tenant, PING, session)).status).toBe(404);
    });
  });

  it("refuses private addresses with the production address rule", async () => {
    const server = await startUpstream();
    const tenant = await publishTenant(admin, server);
    const strict = await startGateway({
      redisUrl: redis.s1GatewayUrl,
      edges: { resolveHost: resolveToLoopback },
    });
    await strict.waitUntilReady();

    const answer = await strict.send(tenant, INITIALIZE);

    expect(messagesOf(answer)).toMatchObject([{ error: { code: -32009 } }]);
    expect(answer.log).toMatchObject({ outcome: "VF_UPSTREAM_UNREACHABLE" });
    expect(server.requests).toEqual([]);
  });

  it("sends nothing upstream when the credential is bound to another upstream", async () => {
    const server = await startUpstream();
    const other = await publishTenant(admin, server);
    const credential = await sealCredential(other, { secret: UPSTREAM_TOKEN });
    const tenant = await publishTenant(admin, server, { upstream: { credential } });

    expect((await gateway.send(tenant, INITIALIZE)).status).toBe(503);
    expect(server.requests).toEqual([]);
  });

  it("sends no credential to an upstream that needs none", async () => {
    const server = await startUpstream();
    const tenant = withUpstream(await publishTenant(admin, server), {
      authType: AuthType.AUTH_TYPE_NONE,
      credentialState: CredentialState.CREDENTIAL_STATE_NONE,
      credential: undefined,
      credentialVersion: 0,
    });
    await publish(admin, tenant, { version: 2n });

    expect((await gateway.send(tenant, INITIALIZE)).status).toBe(200);
    expect(server.requests[0]?.headers.authorization).toBeUndefined();
  });

  it("follows no redirect", async () => {
    const server = await startUpstream({ behaviour: FakeMcpBehaviours.REDIRECT });
    const tenant = await publishTenant(admin, server);

    const answer = await gateway.send(tenant, INITIALIZE);

    expect(messagesOf(answer)).toMatchObject([{ error: { code: -32010 } }]);
    expect(server.requests).toHaveLength(1);
  });
});
