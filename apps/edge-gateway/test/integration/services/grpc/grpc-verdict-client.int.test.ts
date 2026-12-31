import { createServer, type AddressInfo } from "node:net";
import { inspect } from "node:util";
import { credentials, Metadata, status } from "@grpc/grpc-js";
import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import {
  AgentEnvironment,
  EvaluationMode,
  Verdict,
  type EvaluateRequest,
} from "@vetoflux/proto/policy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IVerdictRequest } from "../../../../src/application/ports/services/verdict-client.port.ts";
import { Verdicts } from "../../../../src/domain/enums/verdict.enum.ts";
import { GrpcVerdictClient } from "../../../../src/infrastructure/services/grpc/grpc-verdict-client.ts";
import {
  aVerdictRequest,
  GATEWAY_REQUEST_ID,
  POLICY_VERSION_ID,
} from "../../../builders/verdict-request.builder.ts";
import {
  aPolicyBundle,
  aToolLabels,
  AGENT_ID,
  UPSTREAM_ID,
  WORKSPACE_ID,
} from "../../../builders/workspace-config.builder.ts";
import { freePort } from "../../../e2e/gateway-fixture.ts";
import {
  answerTo,
  LoopbackPolicyEngine,
  type EngineReply,
} from "../../../fakes/services/loopback-policy-engine.ts";

const TIMEOUT_MS = 2_000;
const PROXY_VARIABLES = ["grpc_proxy", "http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"];
const NO_PROXY_VARIABLES = ["no_grpc_proxy", "no_proxy", "NO_PROXY"];
const FAILED_STATUSES = Object.values(status).filter(
  (value): value is status => typeof value === "number" && value !== status.OK,
);

let engine: LoopbackPolicyEngine;
let clients: GrpcVerdictClient[];

beforeEach(async () => {
  clients = [];
  engine = await LoopbackPolicyEngine.start();
});

afterEach(() => {
  clients.forEach((client) => {
    client.close();
  });
  engine.stop();
});

function aClient(
  options: { address?: string; connections?: number; timeoutMs?: number } = {},
): GrpcVerdictClient {
  const client = new GrpcVerdictClient({
    address: engine.address,
    credentials: credentials.createInsecure(),
    connections: 1,
    timeoutMs: TIMEOUT_MS,
    ...options,
  });
  clients.push(client);
  return client;
}

async function failureOf(verdict: Promise<unknown>): Promise<unknown> {
  try {
    await verdict;
  } catch (error) {
    return error;
  }
  throw new Error("the call did not reject");
}

function expectUnavailable(error: unknown, statusName?: string): void {
  if (!isDomainError(error)) {
    throw new Error(`not a DomainError: ${inspect(error)}`);
  }
  expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  if (statusName !== undefined) {
    expect((error.cause as Error).name).toContain(statusName);
  }
}

function expectedMessage(request: IVerdictRequest, bundle: Uint8Array): EvaluateRequest {
  return {
    requestId: GATEWAY_REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    mode: EvaluationMode.EVALUATION_MODE_LIVE,
    policy: {
      policyVersionId: POLICY_VERSION_ID,
      bundleHash: Buffer.from(request.policyBundle.hash),
      bundle: Buffer.from(bundle),
    },
    agent: {
      id: AGENT_ID,
      name: "support-bot",
      environment: AgentEnvironment.AGENT_ENVIRONMENT_PRODUCTION,
    },
    session: { id: "run-1", readPrivate: undefined, readUntrusted: undefined },
    toolCall: {
      toolId: request.toolId,
      toolName: "search_issues",
      upstreamId: UPSTREAM_ID,
      upstreamName: "github",
      labels: aToolLabels({ readsPrivate: true, sendsExternal: true }),
      argumentsJson: Buffer.from(JSON.stringify(request.arguments)),
    },
  };
}

/** Answers NOT_FOUND to the first question, then as told. */
function unknownPolicyFirst(then: (request: EvaluateRequest) => EngineReply): void {
  engine.script = (request, index) => (index === 0 ? { status: status.NOT_FOUND } : then(request));
}

describe("GrpcVerdictClient request", () => {
  it("sends everything the verdict is based on, without the policy bytes", async () => {
    const request = aVerdictRequest();

    await expect(aClient().evaluate(request)).resolves.toBe(Verdicts.ALLOW);

    expect(engine.received.map((received) => received.request)).toEqual([
      expectedMessage(request, new Uint8Array()),
    ]);
    const metadata = engine.received[0]?.metadata;
    expect(metadata?.get("x-vf-request-id")).toEqual([GATEWAY_REQUEST_ID]);
    expect(metadata?.get("x-vf-workspace-id")).toEqual([WORKSPACE_ID]);
  });

  it("sends the bundle once after NOT_FOUND, with the same call otherwise", async () => {
    const request = aVerdictRequest();
    unknownPolicyFirst((asked) => ({ response: answerTo(asked) }));

    await expect(aClient({ connections: 3 }).evaluate(request)).resolves.toBe(Verdicts.ALLOW);

    expect(engine.received.map((received) => received.request)).toEqual([
      expectedMessage(request, new Uint8Array()),
      expectedMessage(request, request.policyBundle.bytes),
    ]);
    const [first, second] = engine.received;
    expect(second?.peer).toBe(first?.peer);
    expect(second?.metadata.get("x-vf-request-id")).toEqual([GATEWAY_REQUEST_ID]);
    expect(second?.metadata.get("x-vf-workspace-id")).toEqual([WORKSPACE_ID]);
  });

  it("leaves the bundle out again on the next call", async () => {
    unknownPolicyFirst((asked) => ({ response: answerTo(asked) }));
    const client = aClient();

    await client.evaluate(aVerdictRequest());
    await client.evaluate(aVerdictRequest());

    expect(engine.received[2]?.request.policy?.bundle).toEqual(Buffer.alloc(0));
  });

  it("sends an empty object for absent arguments and an empty id without a session", async () => {
    await aClient().evaluate(aVerdictRequest({ arguments: null, sessionLabel: null }));

    const sent = engine.received[0]?.request;
    expect(sent?.toolCall?.argumentsJson.toString("utf8")).toBe("{}");
    expect(sent?.session?.id).toBe("");
  });

  it.each([
    [null, null],
    [true, true],
    [false, false],
    [true, false],
    [null, false],
  ])("sends the session flags %j and %j as they are", async (readPrivate, readUntrusted) => {
    await aClient().evaluate(aVerdictRequest({ sessionFlags: { readPrivate, readUntrusted } }));

    const session = engine.received[0]?.request.session;
    expect(session?.readPrivate).toBe(readPrivate ?? undefined);
    expect(session?.readUntrusted).toBe(readUntrusted ?? undefined);
  });

  it.each([
    ["production", AgentEnvironment.AGENT_ENVIRONMENT_PRODUCTION],
    ["staging", AgentEnvironment.AGENT_ENVIRONMENT_STAGING],
    ["development", AgentEnvironment.AGENT_ENVIRONMENT_DEVELOPMENT],
  ] as const)("sends the %s environment", async (agentEnvironment, expected) => {
    await aClient().evaluate(aVerdictRequest({ agentEnvironment }));

    expect(engine.received[0]?.request.agent?.environment).toBe(expected);
  });
});

describe("GrpcVerdictClient blocks on every gRPC status", () => {
  it.each(FAILED_STATUSES.filter((code) => code !== status.NOT_FOUND))(
    "rejects after one request for status %i",
    async (code) => {
      engine.script = () => ({ status: code });

      const error = await failureOf(aClient().evaluate(aVerdictRequest()));

      expectUnavailable(error, status[code]);
      expect(engine.received).toHaveLength(1);
    },
  );

  it("never sends a third request after NOT_FOUND twice", async () => {
    engine.script = () => ({ status: status.NOT_FOUND });

    const error = await failureOf(aClient().evaluate(aVerdictRequest()));

    expectUnavailable(error, "NOT_FOUND");
    expect(engine.received).toHaveLength(2);
  });

  it("rejects with the status of the second try", async () => {
    unknownPolicyFirst(() => ({ status: status.UNAVAILABLE }));

    const error = await failureOf(aClient().evaluate(aVerdictRequest()));

    expectUnavailable(error, "UNAVAILABLE");
    expect(engine.received).toHaveLength(2);
  });
});

describe("GrpcVerdictClient reads the verdict", () => {
  it.each([
    ["ALLOW", Verdict.VERDICT_ALLOW, Verdicts.ALLOW],
    ["BLOCK", Verdict.VERDICT_BLOCK, Verdicts.BLOCK],
    ["REQUIRE_APPROVAL", Verdict.VERDICT_REQUIRE_APPROVAL, Verdicts.BLOCK],
  ])("reads %s", async (_name, verdict, expected) => {
    engine.script = (request) => ({ response: answerTo(request, verdict) });

    await expect(aClient().evaluate(aVerdictRequest())).resolves.toBe(expected);
  });

  it.each([Verdict.VERDICT_UNSPECIFIED, 4, 99])("rejects the verdict number %i", async (value) => {
    engine.script = (request) => ({ response: answerTo(request, value as Verdict) });

    const error = await failureOf(aClient().evaluate(aVerdictRequest()));

    expectUnavailable(error);
    expect(engine.received).toHaveLength(1);
  });

  const foreign = [
    ["another request id", { requestId: "77777777-7777-4777-8777-777777777777" }],
    ["no request id", { requestId: "" }],
    ["another policy version", { policyVersionId: "77777777-7777-4777-8777-777777777777" }],
    ["no policy version", { policyVersionId: "" }],
    ["another hash", { policyBundleHash: Buffer.from(aPolicyBundle("other").hash) }],
    ["an empty hash", { policyBundleHash: Buffer.alloc(0) }],
  ] as const;
  const verdicts = [Verdict.VERDICT_ALLOW, Verdict.VERDICT_BLOCK, Verdict.VERDICT_REQUIRE_APPROVAL];

  describe.each(foreign)("an answer naming %s", (_name, changed) => {
    it.each(verdicts)("is rejected with verdict %i", async (verdict) => {
      engine.script = (request) => ({ response: answerTo(request, verdict, changed) });

      const error = await failureOf(aClient().evaluate(aVerdictRequest()));

      expectUnavailable(error);
      expect(engine.received).toHaveLength(1);
    });

    it("is rejected after the second try too", async () => {
      unknownPolicyFirst((request) => ({
        response: answerTo(request, Verdict.VERDICT_ALLOW, changed),
      }));

      const error = await failureOf(aClient().evaluate(aVerdictRequest()));

      expectUnavailable(error);
      expect(engine.received).toHaveLength(2);
    });
  });
});

describe("GrpcVerdictClient time limit", () => {
  it("rejects a late answer", async () => {
    engine.script = () => ({ silent: true });
    const startedAt = performance.now();

    const error = await failureOf(aClient({ timeoutMs: 300 }).evaluate(aVerdictRequest()));

    expectUnavailable(error, "DEADLINE_EXCEEDED");
    expect(performance.now() - startedAt).toBeLessThan(1_000);
    expect(engine.received).toHaveLength(1);
  });

  it("gives both tries one time limit together", async () => {
    engine.script = (_request, index) =>
      index === 0 ? { status: status.NOT_FOUND, delayMs: 700 } : { silent: true };
    const startedAt = performance.now();

    const error = await failureOf(aClient({ timeoutMs: 1_000 }).evaluate(aVerdictRequest()));

    expectUnavailable(error, "DEADLINE_EXCEEDED");
    // A fresh limit for the second try would end after 1,700 ms.
    expect(performance.now() - startedAt).toBeLessThan(1_450);
    expect(engine.received).toHaveLength(2);
  });
});

describe("GrpcVerdictClient connections", () => {
  it("rejects when no server is listening", async () => {
    const address = `127.0.0.1:${String(await freePort())}`;

    const error = await failureOf(aClient({ address }).evaluate(aVerdictRequest()));

    expectUnavailable(error, "UNAVAILABLE");
  });

  it.each([1, 3])("takes %i separate connections in turn", async (connections) => {
    const client = aClient({ connections });

    for (let call = 0; call < 9; call += 1) {
      await client.evaluate(aVerdictRequest());
    }

    const peers = engine.received.map((received) => received.peer);
    expect(new Set(peers).size).toBe(connections);
    expect(peers).toEqual(peers.map((_peer, index) => peers[index % connections]));
  });

  it("works again soon after the server was down for a while", async () => {
    const client = aClient();
    await client.evaluate(aVerdictRequest());
    const { port } = engine;
    engine.stop();
    // Long enough for an unlimited reconnect backoff to grow past the wait below.
    const downUntil = performance.now() + 7_000;
    while (performance.now() < downUntil) {
      expectUnavailable(await failureOf(client.evaluate(aVerdictRequest())));
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    engine = await LoopbackPolicyEngine.start(port);

    await vi.waitFor(
      async () => {
        await expect(client.evaluate(aVerdictRequest())).resolves.toBe(Verdicts.ALLOW);
      },
      { timeout: 2_500, interval: 100 },
    );
  });

  it("never goes through an HTTP proxy from the environment", async () => {
    let proxied = 0;
    const proxy = createServer((socket) => {
      proxied += 1;
      socket.destroy();
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const { port } = proxy.address() as AddressInfo;
    PROXY_VARIABLES.forEach((name) => vi.stubEnv(name, `http://127.0.0.1:${String(port)}`));
    NO_PROXY_VARIABLES.forEach((name) => vi.stubEnv(name, undefined));
    try {
      await expect(aClient().evaluate(aVerdictRequest())).resolves.toBe(Verdicts.ALLOW);
      expect(proxied).toBe(0);
    } finally {
      vi.unstubAllEnvs();
      await new Promise((resolve) => proxy.close(resolve));
    }
  });
});

describe("GrpcVerdictClient errors", () => {
  const PLANTED = {
    argument: "planted-argument-value",
    policy: "planted-policy-bytes",
    text: "planted-server-text",
    metadata: "planted-metadata-value",
  };
  const metadata = new Metadata();
  metadata.set("x-planted", PLANTED.metadata);
  const refusal = (code: status): EngineReply => ({
    status: code,
    details: PLANTED.text,
    metadata,
  });
  const foreignAnswer = (request: EvaluateRequest): EngineReply => ({
    response: answerTo(request, Verdict.VERDICT_ALLOW, {
      requestId: PLANTED.text,
      agentMessage: PLANTED.text,
    }),
  });
  const unsetAnswer = (request: EvaluateRequest): EngineReply => ({
    response: answerTo(request, Verdict.VERDICT_UNSPECIFIED, { agentMessage: PLANTED.text }),
  });

  it.each<[string, (request: EvaluateRequest, index: number) => EngineReply]>([
    ["an internal error", () => refusal(status.INTERNAL)],
    ["a refused argument", () => refusal(status.INVALID_ARGUMENT)],
    [
      "a failed second try",
      (_request, index) => refusal(index === 0 ? status.NOT_FOUND : status.INTERNAL),
    ],
    ["a foreign answer", foreignAnswer],
    ["an unset verdict", unsetAnswer],
    ["a late answer", () => ({ silent: true })],
  ])("holds nothing of the server, arguments or policy after %s", async (_name, script) => {
    engine.script = script;
    const request = aVerdictRequest({
      arguments: { query: PLANTED.argument },
      policyBundle: aPolicyBundle(PLANTED.policy),
    });

    const error = await failureOf(aClient({ timeoutMs: 500 }).evaluate(request));

    expectUnavailable(error);
    const written = inspect(error, { depth: 10 });
    Object.values(PLANTED).forEach((value) => {
      expect(written).not.toContain(value);
      // As a Buffer is printed.
      expect(written).not.toContain(
        Buffer.from(value)
          .toString("hex")
          .replace(/(..)\B/g, "$1 "),
      );
    });
  });
});
