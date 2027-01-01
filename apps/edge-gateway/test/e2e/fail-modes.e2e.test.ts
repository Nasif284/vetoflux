import { randomUUID } from "node:crypto";
import { credentials, status } from "@grpc/grpc-js";
import { FailMode } from "@vetoflux/proto";
import { Verdict, type EvaluateRequest } from "@vetoflux/proto/policy";
import type { FakeMcpServer } from "@vetoflux/testkit/mcp";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GrpcVerdictClient } from "../../src/infrastructure/services/grpc/grpc-verdict-client.ts";
import {
  answerTo,
  LoopbackPolicyEngine,
  type EngineReply,
} from "../fakes/services/loopback-policy-engine.ts";
import { clientFor } from "../integration/redis-clients.ts";
import { freePort, startGateway, stopGateways, type ITestGateway } from "./gateway-fixture.ts";
import {
  approvedTool,
  CALL,
  ECHO,
  methodsSeenBy,
  openSession,
  publishTenant,
  resolveToLoopback,
  startUpstream,
  stopFakeUpstreams,
  trustFakeUpstreams,
} from "./mcp-fixture.ts";

const VERDICT_TIMEOUT_MS = 50;
const UNKNOWN_VERDICT: number = 99;
// The gateway and its gRPC client each have a timer, and either can end first.
const TIMED_OUT = /did not come in time|DEADLINE_EXCEEDED/;
const READ_TOOL = {
  readsPrivate: false,
  readsUntrusted: false,
  sendsExternal: false,
  writesData: false,
};
const WRITE_TOOL = { ...READ_TOOL, writesData: true };
const { FAIL_MODE_CLOSED: CLOSED, FAIL_MODE_OPEN: OPEN } = FailMode;

let redis: IStartedRedis;
let admin: Redis;
let engine: LoopbackPolicyEngine;
let gateway: ITestGateway;
let gatewayWithoutEngine: ITestGateway;
let server: FakeMcpServer;
const verdictClients: GrpcVerdictClient[] = [];

beforeAll(async () => {
  trustFakeUpstreams();
  redis = await startRedis();
  admin = await clientFor(redis.adminUrl);
  engine = await LoopbackPolicyEngine.start();
  gateway = await gatewayFor(engine.address);
  gatewayWithoutEngine = await gatewayFor(`127.0.0.1:${String(await freePort())}`);
});

beforeEach(async () => {
  engine.script = (request) => ({ response: answerTo(request) });
  server = await startUpstream();
});

afterAll(async () => {
  await stopGateways();
  verdictClients.forEach((client) => {
    client.close();
  });
  engine.stop();
  await stopFakeUpstreams();
  admin.disconnect();
  await redis.stop();
});

async function gatewayFor(address: string): Promise<ITestGateway> {
  const verdictClient = new GrpcVerdictClient({
    address,
    credentials: credentials.createInsecure(),
    connections: 1,
    timeoutMs: VERDICT_TIMEOUT_MS,
  });
  verdictClients.push(verdictClient);
  const started = await startGateway({
    redisUrl: redis.s1GatewayUrl,
    edges: { resolveHost: resolveToLoopback, isAllowedAddress: () => true, verdictClient },
  });
  await started.waitUntilReady();
  return started;
}

interface IModes {
  readonly failModeReadTools: FailMode;
  readonly failModeWriteTools: FailMode;
}

interface IExpected {
  readonly status: number;
  readonly reason?: RegExp;
}

// Sent again on a slow machine, where a 50 ms limit can end before the answer under test comes.
async function expectAnswer(
  target: ITestGateway,
  labels: typeof READ_TOOL,
  modes: IModes,
  expected: IExpected,
): Promise<void> {
  const tenant = await publishTenant(admin, server, {
    header: modes,
    upstream: { tools: [approvedTool(ECHO, labels)] },
  });
  const session = await openSession(target, tenant);
  await vi.waitFor(
    async () => {
      const received = await target.send(tenant, CALL, session);
      expect(received.status).toBe(expected.status);
      if (expected.reason !== undefined) {
        expect(received.log["reason"]).toMatch(expected.reason);
      }
    },
    { timeout: 10_000, interval: 100 },
  );
}

const forwardedCalls = (): number =>
  methodsSeenBy(server).filter((method) => method === "tools/call").length;

describe.each([
  ["a read tool", READ_TOOL],
  ["a write tool", WRITE_TOOL],
])("fail modes: %s", (_tool, labels) => {
  describe.each([
    ["open", { failModeReadTools: OPEN, failModeWriteTools: OPEN }],
    ["closed", { failModeReadTools: CLOSED, failModeWriteTools: CLOSED }],
  ])("the bundle says %s", (_mode, modes) => {
    // Without it, the tests below could pass because such a call is never forwarded at all.
    it("forwards the call when the policy engine allows it", async () => {
      await expectAnswer(gateway, labels, modes, { status: 200 });

      expect(forwardedCalls()).toBe(1);
    });

    it.each<[string, RegExp, (request: EvaluateRequest) => EngineReply]>([
      ["times out", TIMED_OUT, () => ({ silent: true })],
      ["is overloaded", /RESOURCE_EXHAUSTED/, () => ({ status: status.RESOURCE_EXHAUSTED })],
      [
        "answers another question",
        /FOREIGN_ANSWER/,
        (request) => ({
          response: answerTo(request, Verdict.VERDICT_ALLOW, { requestId: randomUUID() }),
        }),
      ],
      [
        "answers an unknown verdict",
        /UNKNOWN_VERDICT/,
        (request) => ({ response: answerTo(request, UNKNOWN_VERDICT as Verdict) }),
      ],
    ])("blocks when the policy engine %s", async (_failure, reason, script) => {
      engine.script = script;

      await expectAnswer(gateway, labels, modes, { status: 503, reason });

      expect(forwardedCalls()).toBe(0);
    });

    it("blocks when the policy engine is unreachable", async () => {
      await expectAnswer(gatewayWithoutEngine, labels, modes, {
        status: 503,
        reason: /UNAVAILABLE/,
      });

      expect(forwardedCalls()).toBe(0);
    });
  });
});
