import { randomUUID } from "node:crypto";
import { credentials, Metadata } from "@grpc/grpc-js";
import {
  PolicyEngineClient,
  RuleAction,
  type ValidatePolicyRequest,
  type ValidatePolicyResponse,
} from "@vetoflux/proto/policy";
import type { FakeMcpServer } from "@vetoflux/testkit/mcp";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GrpcVerdictClient } from "../../src/infrastructure/services/grpc/grpc-verdict-client.ts";
import { clientFor } from "../integration/redis-clients.ts";
import {
  logLines,
  startGateway,
  stopGateways,
  type IMcpAnswer,
  type ITenant,
  type ITestGateway,
} from "./gateway-fixture.ts";
import {
  approvedTool,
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
import { startPolicyEngine, type IPolicyEngineProcess } from "./policy-engine-process.ts";

const RULE_EXPRESSION =
  'has(args.query) && sql.statement(args.query) == "delete" && !sql.has_where(args.query)';
const RUN_QUERY = { name: "run_query", description: "Runs SQL", inputSchema: { type: "object" } };
const SEND_EMAIL = {
  name: "send_email",
  description: "Sends a mail",
  inputSchema: { type: "object" },
};
const HARMLESS = {
  readsPrivate: false,
  readsUntrusted: false,
  sendsExternal: false,
  writesData: false,
};
const SELECT = "SELECT * FROM vf_marker_customers";
const DELETE = "DELETE FROM vf_marker_customers";
const MAIL_BODY = "vf-marker-mail-body";
const BLOCKED = [{ error: { code: -32001, data: { code: "VF_POLICY_BLOCKED" } } }];

let redis: IStartedRedis;
let admin: Redis;
let engine: IPolicyEngineProcess;
let gateway: ITestGateway;
const verdictClients: GrpcVerdictClient[] = [];

beforeAll(async () => {
  trustFakeUpstreams();
  redis = await startRedis();
  admin = await clientFor(redis.adminUrl);
  engine = await startPolicyEngine();
  gateway = await gatewayFor(engine);
});

afterAll(async () => {
  await stopGateways();
  verdictClients.forEach((client) => {
    client.close();
  });
  await engine.stop();
  await stopFakeUpstreams();
  admin.disconnect();
  await redis.stop();
});

async function gatewayFor({ address }: IPolicyEngineProcess): Promise<ITestGateway> {
  const verdictClient = new GrpcVerdictClient({
    address,
    credentials: credentials.createInsecure(),
    connections: 2,
    timeoutMs: 50,
  });
  verdictClients.push(verdictClient);
  const started = await startGateway({
    redisUrl: redis.s1GatewayUrl,
    edges: { resolveHost: resolveToLoopback, isAllowedAddress: () => true, verdictClient },
  });
  await started.waitUntilReady();
  return started;
}

/** S2 builds the bundle, as it does for S4. */
async function validatePolicy(
  { address }: IPolicyEngineProcess,
  workspaceId: string,
  policyVersionId: string,
): Promise<ValidatePolicyResponse> {
  const request: ValidatePolicyRequest = {
    requestId: randomUUID(),
    workspaceId,
    policyVersionId,
    policyVersionNo: 1,
    rules: [
      {
        key: "sql-block-delete",
        priority: 10,
        expression: RULE_EXPRESSION,
        action: RuleAction.RULE_ACTION_BLOCK,
        approvalRoute: "",
        agentMessage: "",
        isEnabled: true,
      },
    ],
  };
  const metadata = new Metadata();
  metadata.set("x-vf-request-id", request.requestId);
  metadata.set("x-vf-workspace-id", workspaceId);
  const client = new PolicyEngineClient(address, credentials.createInsecure());
  try {
    return await new Promise((resolve, reject) => {
      const options = { deadline: Date.now() + 10_000 };
      client.validatePolicy(request, metadata, options, (error, response) => {
        if (error === null) {
          resolve(response);
        } else {
          reject(error);
        }
      });
    });
  } finally {
    client.close();
  }
}

interface IScenario {
  readonly server: FakeMcpServer;
  readonly tenant: ITenant;
  readonly session: Record<string, string>;
}

async function aScenario(
  target: ITestGateway,
  s2: IPolicyEngineProcess,
  options: { policyWorkspaceId?: string } = {},
): Promise<IScenario> {
  const workspaceId = randomUUID();
  const policyVersionId = randomUUID();
  const draft = await validatePolicy(s2, options.policyWorkspaceId ?? workspaceId, policyVersionId);
  expect(draft.errors).toEqual([]);
  const server = await startUpstream({ pages: [[RUN_QUERY, SEND_EMAIL]] });
  const tenant = await publishTenant(admin, server, {
    workspaceId,
    policy: { bytes: draft.compiledBundle, hash: draft.bundleHash },
    header: { policyVersionId },
    upstream: {
      tools: [
        approvedTool(RUN_QUERY, HARMLESS),
        approvedTool(SEND_EMAIL, { ...HARMLESS, sendsExternal: true }),
      ],
    },
  });
  return { server, tenant, session: await openSession(target, tenant) };
}

/** S2 builds a policy on first use, which can take longer than the gateway waits. */
async function decided(send: () => Promise<IMcpAnswer>, notYet = /./): Promise<IMcpAnswer> {
  const deadline = Date.now() + 10_000;
  let answer = await send();
  while (answer.status === 503 && notYet.test(String(answer.log["reason"]))) {
    if (Date.now() > deadline) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    answer = await send();
  }
  return answer;
}

function sendCall(
  target: ITestGateway,
  { tenant, session }: IScenario,
  name: string,
  args: Record<string, unknown>,
): () => Promise<IMcpAnswer> {
  const message = rpc("tools/call", { name, arguments: args });
  return () => target.send(tenant, message, session);
}

const forwardedCalls = ({ server }: IScenario): number =>
  methodsSeenBy(server).filter((method) => method === "tools/call").length;

describe("the gateway with the real policy engine", () => {
  it("forwards an allowed call once", async () => {
    const scenario = await aScenario(gateway, engine);

    const answer = await decided(sendCall(gateway, scenario, "run_query", { query: SELECT }));

    expect(answer.status).toBe(200);
    expect(messagesOf(answer).at(-1)).toMatchObject({
      result: { content: [{ type: "text", text: "called run_query" }] },
    });
    expect(forwardedCalls(scenario)).toBe(1);
  });

  it("blocks a DELETE without a WHERE, which never reaches the upstream", async () => {
    const scenario = await aScenario(gateway, engine);

    const answer = await decided(sendCall(gateway, scenario, "run_query", { query: DELETE }));

    expect(answer.status).toBe(200);
    expect(messagesOf(answer)).toMatchObject(BLOCKED);
    expect(forwardedCalls(scenario)).toBe(0);
  });

  it("blocks a sending tool, because the session flags are unknown", async () => {
    const scenario = await aScenario(gateway, engine);

    const answer = await decided(sendCall(gateway, scenario, "send_email", { body: MAIL_BODY }));

    expect(answer.status).toBe(200);
    expect(messagesOf(answer)).toMatchObject(BLOCKED);
    expect(forwardedCalls(scenario)).toBe(0);
  });

  it("blocks when the policy belongs to another workspace", async () => {
    const scenario = await aScenario(gateway, engine, { policyWorkspaceId: randomUUID() });
    const send = sendCall(gateway, scenario, "run_query", { query: SELECT });

    const answer = await decided(send, /DEADLINE_EXCEEDED/);

    expect(answer.status).toBe(503);
    expect(answer.log["reason"]).toContain("INVALID_ARGUMENT");
    expect(forwardedCalls(scenario)).toBe(0);
  });

  it("writes no arguments, SQL text or rule expression to any log", () => {
    // The tests above made these calls; without them this would prove nothing.
    expect(engine.output()).toMatch(/"method": ?"Evaluate"/);
    const written = [...logLines, engine.output()].join("\n");

    [SELECT, DELETE, "vf_marker", MAIL_BODY, "sql.has_where", RULE_EXPRESSION].forEach((text) => {
      expect(written).not.toContain(text);
    });
  });

  it("answers 503 and forwards nothing while the policy engine is stopped", async () => {
    const own = await startPolicyEngine();
    try {
      const target = await gatewayFor(own);
      const scenario = await aScenario(target, own);
      await own.stop();

      const answer = await sendCall(target, scenario, "run_query", { query: SELECT })();

      expect(answer.status).toBe(503);
      expect(answer.log["reason"]).toContain("UNAVAILABLE");
      expect(forwardedCalls(scenario)).toBe(0);
    } finally {
      await own.stop();
    }
  });
});
