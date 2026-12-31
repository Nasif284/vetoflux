import { execFileSync } from "node:child_process";

import {
  credentials,
  Server,
  ServerCredentials,
  type handleUnaryCall,
  type ServiceError,
} from "@grpc/grpc-js";
import { describe, expect, it } from "vitest";

import {
  AgentEnvironment,
  DecisionReason,
  DetectionKind,
  DetectionTarget,
  EvaluationMode,
  PolicyEngineClient,
  PolicyEngineService,
  RuleAction,
  ScanDirection,
  SuggestionConfidence,
  Verdict,
  type EvaluateRequest,
  type EvaluateResponse,
  type ScanRequest,
  type ScanResponse,
  type ScanToolDefinitionRequest,
  type ScanToolDefinitionResponse,
  type ValidatePolicyRequest,
  type ValidatePolicyResponse,
} from "../src/policy.ts";

const IDS = { requestId: "request-1", workspaceId: "workspace-1" };
const HASH = Buffer.alloc(32, 0x44);
const RULE = {
  key: "refund-over-1000",
  priority: 1,
  expression: "args.amount > 1000",
  action: RuleAction.RULE_ACTION_BLOCK,
  approvalRoute: "",
  agentMessage: "Blocked.",
  isEnabled: true,
};

const evaluateRequest: EvaluateRequest = {
  ...IDS,
  mode: EvaluationMode.EVALUATION_MODE_LIVE,
  policy: { policyVersionId: "policy-1", bundleHash: HASH, bundle: Buffer.from("bundle") },
  agent: {
    id: "agent-1",
    name: "support-bot",
    environment: AgentEnvironment.AGENT_ENVIRONMENT_STAGING,
  },
  session: { id: "session-1", readPrivate: false, readUntrusted: true },
  toolCall: {
    toolId: "tool-1",
    toolName: "stripe_refund",
    upstreamId: "upstream-1",
    upstreamName: "payments",
    labels: {
      readsPrivate: false,
      readsUntrusted: true,
      sendsExternal: true,
      writesData: false,
      canReceivePii: true,
    },
    argumentsJson: Buffer.from('{"amount":1500}'),
  },
};
const evaluateResponse: EvaluateResponse = {
  verdict: Verdict.VERDICT_BLOCK,
  reason: DecisionReason.DECISION_REASON_RULE,
  decidingRuleKey: RULE.key,
  matchedRules: [{ ruleKey: RULE.key, action: RULE.action, failed: false }],
  approvalRoute: "",
  agentMessage: "Blocked.",
  detections: [],
  requestId: IDS.requestId,
  policyVersionId: "policy-1",
  policyBundleHash: HASH,
  policyVersionNo: 7,
};
const scanRequest: ScanRequest = {
  ...IDS,
  direction: ScanDirection.SCAN_DIRECTION_TOOL_RESULT,
  text: "a@example.test",
};
const scanResponse: ScanResponse = {
  detections: [
    {
      kind: DetectionKind.DETECTION_KIND_EMAIL,
      jsonPointer: "",
      target: DetectionTarget.DETECTION_TARGET_STRING,
      start: 0,
      end: 14,
    },
  ],
  scannedBytes: 14n,
  requestId: IDS.requestId,
};
const validateRequest: ValidatePolicyRequest = {
  ...IDS,
  policyVersionId: "policy-1",
  policyVersionNo: 7,
  rules: [RULE],
};
const validateResponse: ValidatePolicyResponse = {
  valid: true,
  errors: [],
  warnings: [],
  compiledBundle: Buffer.from("bundle"),
  bundleHash: HASH,
};
const toolRequest: ScanToolDefinitionRequest = {
  ...IDS,
  toolName: "search",
  definitionJson: Buffer.from('{"description":"Search"}'),
};
const toolResponse: ScanToolDefinitionResponse = {
  findings: [],
  suggestedLabels: {
    readsPrivate: true,
    readsUntrusted: false,
    sendsExternal: false,
    writesData: false,
    confidence: SuggestionConfidence.SUGGESTION_CONFIDENCE_LOW,
  },
};

interface IReceived {
  path: string;
  request: unknown;
}

type Callback<T> = (error: ServiceError | null, response: T) => void;

function answer<Request, Response>(
  received: IReceived[],
  response: Response,
): handleUnaryCall<Request, Response> {
  return (call, callback) => {
    received.push({ path: call.getPath(), request: call.request });
    callback(null, response);
  };
}

function reply<T>(send: (done: Callback<T>) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    send((error, response) => {
      if (error === null) {
        resolve(response);
      } else {
        reject(error);
      }
    });
  });
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.bindAsync("127.0.0.1:0", ServerCredentials.createInsecure(), (error, port) => {
      if (error === null) {
        resolve(port);
      } else {
        reject(error);
      }
    });
  });
}

async function callEngine(
  send: (client: PolicyEngineClient) => Promise<unknown>,
): Promise<{ received: IReceived[]; response: unknown }> {
  const received: IReceived[] = [];
  const server = new Server();
  let client: PolicyEngineClient | undefined;
  try {
    server.addService(PolicyEngineService, {
      evaluate: answer(received, evaluateResponse),
      scan: answer(received, scanResponse),
      validatePolicy: answer(received, validateResponse),
      scanToolDefinition: answer(received, toolResponse),
    });
    const port = await listen(server);
    client = new PolicyEngineClient(`127.0.0.1:${String(port)}`, credentials.createInsecure());
    return { received, response: await send(client) };
  } finally {
    client?.close();
    server.forceShutdown();
  }
}

describe("policy engine service stubs", () => {
  it.each<[string, unknown, unknown, (client: PolicyEngineClient) => Promise<unknown>]>([
    [
      "Evaluate",
      evaluateRequest,
      evaluateResponse,
      (client) => reply((done) => client.evaluate(evaluateRequest, done)),
    ],
    [
      "Scan",
      scanRequest,
      scanResponse,
      (client) => reply((done) => client.scan(scanRequest, done)),
    ],
    [
      "ValidatePolicy",
      validateRequest,
      validateResponse,
      (client) => reply((done) => client.validatePolicy(validateRequest, done)),
    ],
    [
      "ScanToolDefinition",
      toolRequest,
      toolResponse,
      (client) => reply((done) => client.scanToolDefinition(toolRequest, done)),
    ],
  ])("carries %s over loopback unchanged", async (method, request, expected, send) => {
    const { received, response } = await callEngine(send);

    const path = `/vetoflux.policy.v1.PolicyEngine/${method}`;
    expect(received).toEqual([{ path, request }]);
    expect(response).toEqual(expected);
  });

  it("has no method beyond the four", () => {
    expect(Object.keys(PolicyEngineService).sort()).toEqual([
      "evaluate",
      "scan",
      "scanToolDefinition",
      "validatePolicy",
    ]);
  });
});

// A fresh process per entry: the test runner's own imports would already have loaded gRPC.
function loadsGrpc(entry: string): string {
  const url = JSON.stringify(new URL(`../src/${entry}`, import.meta.url).href);
  const script = `const { createRequire } = await import("node:module");
    await import(${url});
    const loaded = Object.keys(createRequire(${url}).cache);
    console.log(loaded.some((path) => path.includes("@grpc/grpc-js")));`;
  const options = { encoding: "utf8" } as const;
  return execFileSync(process.execPath, ["--input-type=module", "-e", script], options).trim();
}

describe("the gRPC library", () => {
  it("the config entry loads no gRPC library", () => {
    expect(loadsGrpc("index.ts")).toBe("false");
    expect(loadsGrpc("policy.ts")).toBe("true");
  });
});
