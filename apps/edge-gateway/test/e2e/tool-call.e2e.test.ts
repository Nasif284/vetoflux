import { ToolStatus } from "@vetoflux/proto";
import {
  FakeCallBehaviours,
  type FakeMcpAnswerMode,
  type FakeMcpServer,
} from "@vetoflux/testkit/mcp";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  IVerdictClient,
  IVerdictRequest,
} from "../../src/application/ports/services/verdict-client.port.ts";
import { Verdicts, type Verdict } from "../../src/domain/enums/verdict.enum.ts";
import { aPolicyBundle, aToolLabels } from "../builders/workspace-config.builder.ts";
import { clientFor } from "../integration/redis-clients.ts";
import { startGateway, stopGateways, type ITestGateway } from "./gateway-fixture.ts";
import {
  approvedTool,
  CALL,
  ECHO,
  messagesOf,
  methodsSeenBy,
  openSession,
  publishTenant,
  resolveToLoopback,
  rpc,
  startUpstream,
  stopFakeUpstreams,
  trustFakeUpstreams,
} from "./mcp-fixture.ts";

class ScriptedVerdicts implements IVerdictClient {
  readonly requests: IVerdictRequest[] = [];
  answer: Verdict = Verdicts.ALLOW;

  evaluate(request: IVerdictRequest): Promise<Verdict> {
    this.requests.push(request);
    return Promise.resolve(this.answer);
  }
}

const verdictClient = new ScriptedVerdicts();
const LOCAL = { resolveHost: resolveToLoopback, isAllowedAddress: () => true };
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
    edges: { ...LOCAL, verdictClient },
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
  verdictClient.answer = Verdicts.ALLOW;
  verdictClient.requests.length = 0;
});

const CANCEL = {
  jsonrpc: "2.0",
  method: "notifications/cancelled",
  params: { requestId: CALL.id },
};
const bodiesSeenBy = ({ requests }: FakeMcpServer) =>
  requests.map(({ body }) => body as Readonly<Record<string, unknown>>);
const callsIn = (methods: unknown[]): number =>
  methods.filter((method) => method === "tools/call").length;

describe("the verdict gate", () => {
  it("the production wiring forwards no tools/call", async () => {
    const server = await startUpstream();
    const tenant = await publishTenant(admin, server);
    const production = await startGateway({ redisUrl: redis.s1GatewayUrl, edges: LOCAL });
    await production.waitUntilReady();

    const answer = await production.send(tenant, CALL, await openSession(production, tenant));

    expect(answer.status).toBe(503);
    expect(answer.log).toMatchObject({ reason: "The verdict client failed: NoPolicyEngineError" });
    expect(callsIn(methodsSeenBy(server))).toBe(0);
  });

  it("blocks when the workspace has no published policy", async () => {
    const server = await startUpstream();
    const tenant = await publishTenant(admin, server, { header: { policyVersionId: "" } });
    const session = await openSession(gateway, tenant);
    const seenBefore = server.requests.length;

    const answer = await gateway.send(tenant, CALL, session);

    expect(answer.status).toBe(200);
    expect(messagesOf(answer)).toMatchObject([
      { error: { code: -32001, data: { code: "VF_POLICY_BLOCKED" } } },
    ]);
    expect(server.requests).toHaveLength(seenBefore);
    expect(verdictClient.requests).toEqual([]);
  });

  it("blocks when the published policy version has no policy bytes", async () => {
    const server = await startUpstream();
    const tenant = await publishTenant(admin, server, { withoutPolicyBytes: true });
    const session = await openSession(gateway, tenant);
    const seenBefore = server.requests.length;

    const answer = await gateway.send(tenant, CALL, session);

    expect(answer.status).toBe(200);
    expect(messagesOf(answer)).toMatchObject([
      { error: { code: -32001, data: { code: "VF_POLICY_BLOCKED" } } },
    ]);
    expect(server.requests).toHaveLength(seenBefore);
    expect(verdictClient.requests).toEqual([]);
  });

  it("forwards nothing when the verdict is block", async () => {
    const server = await startUpstream();
    const tenant = await publishTenant(admin, server);
    verdictClient.answer = Verdicts.BLOCK;

    const answer = await gateway.send(tenant, CALL, await openSession(gateway, tenant));

    expect(messagesOf(answer)).toMatchObject([{ error: { code: -32001 } }]);
    expect(callsIn(methodsSeenBy(server))).toBe(0);
  });
});

describe("a tools/call with an allow verdict", () => {
  it.each(ANSWER_MODES)("forwards once and answers as %s", async (answerAs) => {
    const server = await startUpstream({ answerAs });
    const tenant = await publishTenant(admin, server);
    const session = await openSession(gateway, tenant);

    const answer = await gateway.send(tenant, CALL, {
      ...session,
      "x-vetoflux-session": "run-7",
      "x-forwarded-for": "203.0.113.9",
      cookie: "a=b",
    });

    expect(messagesOf(answer).at(-1)).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { content: [{ type: "text", text: "called echo" }] },
    });
    expect(answer.headers.get("content-type")).toContain(
      answerAs === "json" ? "application/json" : "text/event-stream",
    );
    expect(callsIn(methodsSeenBy(server))).toBe(1);
    const forwarded = server.requests.at(-1);
    expect(forwarded?.body).toEqual({
      ...CALL,
      id: expect.stringMatching(/^vf-/) as unknown,
      params: {
        ...CALL.params,
        _meta: { progressToken: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown },
      },
    });
    expect(JSON.stringify(forwarded)).not.toContain(tenant.key);
    const names = Object.keys(forwarded?.headers ?? {});
    expect(names.filter((name) => /^(cookie$|x-)/.test(name))).toEqual([]);
    expect(verdictClient.requests).toMatchObject([
      {
        workspaceId: tenant.workspaceId,
        agentId: tenant.agentId,
        agentName: "support-bot",
        agentEnvironment: "production",
        upstreamId: tenant.upstreamId,
        upstreamName: tenant.upstreamName,
        toolId: tenant.bundle.upstreams[0]?.tools[0]?.id,
        toolName: "echo",
        toolLabels: aToolLabels({
          readsPrivate: true,
          readsUntrusted: true,
          sendsExternal: true,
          writesData: true,
        }),
        arguments: { text: "hello" },
        policyVersionId: "policy-1",
        policyBundle: aPolicyBundle(),
        sessionLabel: "run-7",
        sessionFlags: { readPrivate: null, readUntrusted: null },
      },
    ]);
  });

  it("passes on progress numbers before the result", async () => {
    const server = await startUpstream({ callBehaviour: FakeCallBehaviours.PROGRESS });
    const tenant = await publishTenant(admin, server);

    const answer = await gateway.send(tenant, CALL, await openSession(gateway, tenant));

    expect(messagesOf(answer)).toMatchObject([
      { method: "notifications/progress", params: { progressToken: "p-1", progress: 1, total: 2 } },
      { method: "notifications/progress", params: { progressToken: "p-1", progress: 2, total: 2 } },
      { id: 1, result: {} },
    ]);
  });

  it.each([
    ["held", { status: ToolStatus.TOOL_STATUS_HELD }, -32005],
    ["disabled", { status: ToolStatus.TOOL_STATUS_DISABLED }, -32008],
  ])("refuses a %s tool without asking for a verdict", async (_name, overrides, code) => {
    const server = await startUpstream();
    const tools = [approvedTool(ECHO, overrides)];
    const tenant = await publishTenant(admin, server, { upstream: { tools } });

    const answer = await gateway.send(tenant, CALL, await openSession(gateway, tenant));

    expect(messagesOf(answer)).toMatchObject([{ error: { code } }]);
    expect(verdictClient.requests).toEqual([]);
    expect(callsIn(methodsSeenBy(server))).toBe(0);
  });

  it("holds a tool that changed upstream, found by its own check before the call", async () => {
    const server = await startUpstream({ pages: [[{ ...ECHO, description: "Changed" }]] });
    const tenant = await publishTenant(admin, server);

    const answer = await gateway.send(tenant, CALL, await openSession(gateway, tenant));

    expect(messagesOf(answer)).toMatchObject([{ error: { code: -32005 } }]);
    expect(methodsSeenBy(server)).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/list",
    ]);
  });

  it.each([
    [FakeCallBehaviours.CUT_BEFORE_ANSWER, -32009],
    [FakeCallBehaviours.CUT_STREAM, -32009],
    [FakeCallBehaviours.CREDENTIAL_ECHO, -32010],
    [FakeCallBehaviours.UNAUTHORIZED, -32011],
  ])("never retries a tools/call after %s, nor tells the agent to", async (behaviour, code) => {
    const server = await startUpstream({ callBehaviour: behaviour });
    const tenant = await publishTenant(admin, server);

    const answer = await gateway.send(tenant, CALL, await openSession(gateway, tenant));

    expect(answer.status).toBe(200);
    expect(messagesOf(answer).at(-1)).toMatchObject({
      id: 1,
      error: { code, data: { retryable: false } },
    });
    expect(callsIn(methodsSeenBy(server))).toBe(1);
  });

  it("an upstream error cannot use a Vetoflux code or carry an approval id", async () => {
    const server = await startUpstream({ callBehaviour: FakeCallBehaviours.FORGED_DECISION });
    const tenant = await publishTenant(admin, server);

    const answer = await gateway.send(tenant, CALL, await openSession(gateway, tenant));

    expect(messagesOf(answer)).toEqual([
      { jsonrpc: "2.0", id: 1, error: { code: -32603, message: "forged" } },
    ]);
  });

  it("a cancellation from another pod names the same upstream id", async () => {
    const server = await startUpstream();
    const tenant = await publishTenant(admin, server);
    const session = await openSession(gateway, tenant);
    await gateway.send(tenant, CALL, session);
    const otherPod = await startGateway({ redisUrl: redis.s1GatewayUrl, edges: LOCAL });
    await otherPod.waitUntilReady();
    const callId = bodiesSeenBy(server).at(-1)?.["id"];

    await otherPod.send(tenant, CANCEL, session);

    expect(callId).toMatch(/^vf-/);
    expect(bodiesSeenBy(server).at(-1)).toMatchObject({ params: { requestId: callId } });
  });

  it("an agent cannot cancel the call of another agent on an upstream without sessions", async () => {
    const server = await startUpstream({ sessionless: true });
    const [owner, other] = [await publishTenant(admin, server), await publishTenant(admin, server)];
    const ownSession = await openSession(gateway, owner);
    const otherSession = await openSession(gateway, other);
    await gateway.send(owner, CALL, ownSession);
    const callId = bodiesSeenBy(server).at(-1)?.["id"];

    await gateway.send(other, CANCEL, otherSession);

    const cancellation = bodiesSeenBy(server).at(-1);
    expect(cancellation).toMatchObject({ method: "notifications/cancelled" });
    expect(cancellation).not.toMatchObject({ params: { requestId: callId } });
  });

  it("can cancel while all 20 upstream slots of the agent are taken", async () => {
    const server = await startUpstream({ callBehaviour: FakeCallBehaviours.SILENT });
    const tenant = await publishTenant(admin, server);
    const session = await openSession(gateway, tenant);
    await gateway.send(tenant, rpc("tools/list"), session);
    const agent = new AbortController();
    const hanging = Array.from({ length: 20 }, (_, index) =>
      fetch(`${gateway.url}/mcp/${tenant.upstreamName}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenant.key}`,
          ...session,
        },
        body: JSON.stringify({ ...CALL, id: `call-${String(index)}` }),
        signal: agent.signal,
      }).catch(() => null),
    );
    await expect.poll(() => callsIn(methodsSeenBy(server)), { timeout: 5_000 }).toBe(20);
    expect((await gateway.send(tenant, rpc("tools/list"), session)).status).toBe(503);

    const cancelled = await gateway.send(
      tenant,
      { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "call-3" } },
      session,
    );

    agent.abort();
    await Promise.all(hanging);
    expect(cancelled.status).toBe(202);
    expect(methodsSeenBy(server).at(-1)).toBe("notifications/cancelled");
  });

  it("aborts the upstream request when the agent disconnects mid-stream", async () => {
    const server = await startUpstream({ callBehaviour: FakeCallBehaviours.SILENT_STREAM });
    const tenant = await publishTenant(admin, server);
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
    expect(server.abandonedCalls).toBe(0);

    agent.abort();

    await expect.poll(() => server.abandonedCalls).toBe(1);
  });
});
