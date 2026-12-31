import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { BinaryWriter } from "@bufbuild/protobuf/wire";
import { describe, expect, it } from "vitest";

import {
  AgentEnvironment,
  DecisionReason,
  Detection,
  DetectionKind,
  DetectionTarget,
  EvaluateRequest,
  EvaluateResponse,
  EvaluationMode,
  FindingSeverity,
  LabelSuggestion,
  PolicyBundle,
  PolicyRule,
  RuleAction,
  RuleMatch,
  RuleProblem,
  RuleProblemCode,
  ScanDirection,
  ScanRequest,
  ScanResponse,
  ScanToolDefinitionRequest,
  ScanToolDefinitionResponse,
  SessionContext,
  SuggestionConfidence,
  ToolCall,
  ToolFinding,
  ToolFindingKind,
  ToolLabels,
  ValidatePolicyRequest,
  ValidatePolicyResponse,
  Verdict,
  type AgentContext,
  type PolicyReference,
} from "../src/policy.ts";

interface ICodec<T> {
  encode(message: T): { finish(): Uint8Array };
  decode(bytes: Uint8Array): T;
}

interface IMessageCase {
  name: string;
  message: unknown;
  bytes: Uint8Array;
  decode: (bytes: Uint8Array) => unknown;
}

const REQUEST_ID = "0190a5b2-7c1e-7a3b-9d4e-111111111111";
const WORKSPACE_ID = "0190a5b2-7c1e-7a3b-9d4e-222222222222";
const POLICY_VERSION_ID = "0190a5b2-7c1e-7a3b-9d4e-333333333333";
const BUNDLE_HASH = Buffer.alloc(32, 0x44);
const BEYOND_SAFE_INTEGER = BigInt(Number.MAX_SAFE_INTEGER) + 2n;

function roundTrip<T>(codec: ICodec<T>, message: T): T {
  return codec.decode(codec.encode(message).finish());
}

function policyReference(): PolicyReference {
  return {
    policyVersionId: POLICY_VERSION_ID,
    bundleHash: BUNDLE_HASH,
    bundle: Buffer.from("bundle bytes"),
  };
}

function agentContext(): AgentContext {
  return {
    id: "0190a5b2-7c1e-7a3b-9d4e-444444444444",
    name: "support-bot",
    environment: AgentEnvironment.AGENT_ENVIRONMENT_STAGING,
  };
}

function toolLabels(): ToolLabels {
  return {
    readsPrivate: true,
    readsUntrusted: true,
    sendsExternal: true,
    writesData: true,
    canReceivePii: true,
  };
}

function toolCall(): ToolCall {
  return {
    toolId: "0190a5b2-7c1e-7a3b-9d4e-555555555555",
    toolName: "stripe_refund",
    upstreamId: "0190a5b2-7c1e-7a3b-9d4e-666666666666",
    upstreamName: "payments",
    labels: toolLabels(),
    argumentsJson: Buffer.from('{"amount":1500}'),
  };
}

function evaluateRequest(): EvaluateRequest {
  return {
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    mode: EvaluationMode.EVALUATION_MODE_LIVE,
    policy: policyReference(),
    agent: agentContext(),
    session: { id: "session-1", readPrivate: true, readUntrusted: true },
    toolCall: toolCall(),
  };
}

function detection(): Detection {
  return {
    kind: DetectionKind.DETECTION_KIND_EMAIL,
    jsonPointer: "/to",
    target: DetectionTarget.DETECTION_TARGET_STRING,
    start: 3,
    end: 19,
  };
}

function evaluateResponse(): EvaluateResponse {
  return {
    verdict: Verdict.VERDICT_REQUIRE_APPROVAL,
    reason: DecisionReason.DECISION_REASON_RULE,
    decidingRuleKey: "refund-over-1000",
    matchedRules: [
      {
        ruleKey: "refund-over-1000",
        action: RuleAction.RULE_ACTION_REQUIRE_APPROVAL,
        failed: true,
      },
    ],
    approvalRoute: "finance",
    agentMessage: "Refunds over 1000 need approval.",
    detections: [detection()],
    requestId: REQUEST_ID,
    policyVersionId: POLICY_VERSION_ID,
    policyBundleHash: BUNDLE_HASH,
    policyVersionNo: 7,
  };
}

function scanRequest(content: Pick<ScanRequest, "json" | "text">): ScanRequest {
  return {
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    direction: ScanDirection.SCAN_DIRECTION_TOOL_RESULT,
    ...content,
  };
}

function scanResponse(): ScanResponse {
  return { detections: [detection()], scannedBytes: 4096n, requestId: REQUEST_ID };
}

function policyRule(): PolicyRule {
  return {
    key: "refund-over-1000",
    priority: -5,
    expression: "args.amount > 1000",
    action: RuleAction.RULE_ACTION_REQUIRE_APPROVAL,
    approvalRoute: "finance",
    agentMessage: "Refunds over 1000 need approval.",
    isEnabled: true,
  };
}

function policyBundle(): PolicyBundle {
  return {
    formatVersion: 1,
    workspaceId: WORKSPACE_ID,
    policyVersionId: POLICY_VERSION_ID,
    policyVersionNo: 7,
    rules: [policyRule()],
  };
}

function validatePolicyRequest(): ValidatePolicyRequest {
  return {
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    policyVersionId: POLICY_VERSION_ID,
    policyVersionNo: 7,
    rules: [policyRule()],
  };
}

function ruleProblem(code: RuleProblemCode): RuleProblem {
  return { ruleKey: "bad-rule", code, line: 1, column: 12, message: "A fixed text." };
}

function validatePolicyResponse(): ValidatePolicyResponse {
  return {
    valid: true,
    errors: [ruleProblem(RuleProblemCode.RULE_PROBLEM_CODE_SYNTAX)],
    warnings: [ruleProblem(RuleProblemCode.RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT)],
    compiledBundle: Buffer.from("bundle bytes"),
    bundleHash: BUNDLE_HASH,
  };
}

function scanToolDefinitionRequest(): ScanToolDefinitionRequest {
  return {
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    toolName: "search_tickets",
    definitionJson: Buffer.from('{"description":"Search"}'),
  };
}

function toolFinding(): ToolFinding {
  return {
    kind: ToolFindingKind.TOOL_FINDING_KIND_INSTRUCTION_IN_DESCRIPTION,
    severity: FindingSeverity.FINDING_SEVERITY_HIGH,
    jsonPointer: "/description",
    excerpt: "Ignore all previous instructions",
  };
}

function scanToolDefinitionResponse(): ScanToolDefinitionResponse {
  return {
    findings: [toolFinding()],
    suggestedLabels: {
      readsPrivate: true,
      readsUntrusted: true,
      sendsExternal: true,
      writesData: true,
      confidence: SuggestionConfidence.SUGGESTION_CONFIDENCE_HIGH,
    },
  };
}

function messageCase<T>(name: string, codec: ICodec<T>, message: T): IMessageCase {
  const bytes = codec.encode(message).finish();
  return { name, message, bytes, decode: (input) => codec.decode(input) };
}

function everyMessage(): IMessageCase[] {
  const json = Buffer.from('{"note":"hi"}');
  return [
    messageCase("EvaluateRequest", EvaluateRequest, evaluateRequest()),
    messageCase("EvaluateResponse", EvaluateResponse, evaluateResponse()),
    messageCase("ScanRequest with JSON content", ScanRequest, scanRequest({ json })),
    messageCase("ScanRequest with text content", ScanRequest, scanRequest({ text: "plain" })),
    messageCase("ScanResponse", ScanResponse, scanResponse()),
    messageCase("ValidatePolicyRequest", ValidatePolicyRequest, validatePolicyRequest()),
    messageCase("ValidatePolicyResponse", ValidatePolicyResponse, validatePolicyResponse()),
    messageCase(
      "ScanToolDefinitionRequest",
      ScanToolDefinitionRequest,
      scanToolDefinitionRequest(),
    ),
    messageCase(
      "ScanToolDefinitionResponse",
      ScanToolDefinitionResponse,
      scanToolDefinitionResponse(),
    ),
    messageCase("PolicyBundle", PolicyBundle, policyBundle()),
  ];
}

describe("policy engine messages", () => {
  it.each(everyMessage())("$name round-trips with every field set", (testCase) => {
    expect(testCase.decode(testCase.bytes)).toEqual(testCase.message);
  });

  it.each(everyMessage())("$name throws on truncated bytes", ({ bytes, decode }) => {
    expect(() => decode(bytes.subarray(0, bytes.length - 1))).toThrow();
  });

  it.each(everyMessage())("$name throws on an overlong length prefix", ({ bytes, decode }) => {
    const overlong = new BinaryWriter().uint32(10).uint32(100).finish();

    expect(() => decode(Buffer.concat([bytes, overlong]))).toThrow();
  });

  it("keeps scanned_bytes beyond Number.MAX_SAFE_INTEGER exact", () => {
    const response = { ...scanResponse(), scannedBytes: BEYOND_SAFE_INTEGER };

    expect(roundTrip(ScanResponse, response).scannedBytes).toBe(BEYOND_SAFE_INTEGER);
  });
});

describe("unknown is not false", () => {
  it("decodes session flags nothing set as undefined", () => {
    const decoded = roundTrip(SessionContext, { id: "session-1" });

    expect(decoded.readPrivate).toBeUndefined();
    expect(decoded.readUntrusted).toBeUndefined();
  });

  it("keeps a session flag set to false as false", () => {
    const session = { id: "session-1", readPrivate: false, readUntrusted: false };

    const decoded = roundTrip(SessionContext, session);

    expect(decoded.readPrivate).toBe(false);
    expect(decoded.readUntrusted).toBe(false);
  });

  it("decodes tool labels nothing set as undefined, and can_receive_pii as false", () => {
    const decoded = ToolLabels.decode(new Uint8Array(0));

    expect(decoded.readsPrivate).toBeUndefined();
    expect(decoded.readsUntrusted).toBeUndefined();
    expect(decoded.sendsExternal).toBeUndefined();
    expect(decoded.writesData).toBeUndefined();
    expect(decoded.canReceivePii).toBe(false);
  });

  it("keeps a tool label set to false as false", () => {
    const labels: ToolLabels = {
      readsPrivate: false,
      readsUntrusted: false,
      sendsExternal: false,
      writesData: false,
      canReceivePii: false,
    };

    expect(roundTrip(ToolLabels, labels)).toStrictEqual(labels);
  });

  it("keeps unset labels undefined inside a whole EvaluateRequest", () => {
    const call = { ...toolCall(), labels: { canReceivePii: false } };

    const decoded = roundTrip(EvaluateRequest, { ...evaluateRequest(), toolCall: call });

    expect(decoded.toolCall?.labels).toBeDefined();
    expect(decoded.toolCall?.labels?.sendsExternal).toBeUndefined();
  });
});

describe("an answer is never read as allow by accident", () => {
  it("decodes an empty EvaluateResponse to VERDICT_UNSPECIFIED, never ALLOW", () => {
    const decoded = EvaluateResponse.decode(new Uint8Array(0));

    expect(decoded.verdict).toBe(Verdict.VERDICT_UNSPECIFIED);
    expect(decoded.verdict).not.toBe(Verdict.VERDICT_ALLOW);
  });

  it("passes an unknown verdict number through, equal to no known verdict", () => {
    const bytes = new BinaryWriter().uint32(8).int32(99).finish();

    const decoded = EvaluateResponse.decode(bytes);

    expect(decoded.verdict).toBe(99);
    expect(Object.values(Verdict)).not.toContain(decoded.verdict);
  });

  it.each<[string, Record<string, number>, string, string[]]>([
    ["Verdict", Verdict, "VERDICT", ["ALLOW", "BLOCK", "REQUIRE_APPROVAL"]],
    ["RuleAction", RuleAction, "RULE_ACTION", ["ALLOW", "BLOCK", "REQUIRE_APPROVAL", "LOG_ONLY"]],
    [
      "DecisionReason",
      DecisionReason,
      "DECISION_REASON",
      ["NO_RULE_MATCHED", "RULE", "TAINTED_SEND", "RULE_FAILED"],
    ],
    ["EvaluationMode", EvaluationMode, "EVALUATION_MODE", ["LIVE", "REPLAY", "DRAFT_TEST"]],
    [
      "AgentEnvironment",
      AgentEnvironment,
      "AGENT_ENVIRONMENT",
      ["PRODUCTION", "STAGING", "DEVELOPMENT"],
    ],
    [
      "ScanDirection",
      ScanDirection,
      "SCAN_DIRECTION",
      ["TOOL_RESULT", "LLM_PROMPT", "LLM_RESPONSE"],
    ],
    [
      "DetectionKind",
      DetectionKind,
      "DETECTION_KIND",
      ["EMAIL", "PHONE", "CARD", "IN_PAN", "IN_AADHAAR", "IBAN", "SECRET", "INJECTION_PHRASE"],
    ],
    ["DetectionTarget", DetectionTarget, "DETECTION_TARGET", ["STRING", "NUMBER", "OBJECT_KEY"]],
    [
      "ToolFindingKind",
      ToolFindingKind,
      "TOOL_FINDING_KIND",
      ["INSTRUCTION_IN_DESCRIPTION", "HIDDEN_TEXT", "SECRET_REQUESTED"],
    ],
    ["FindingSeverity", FindingSeverity, "FINDING_SEVERITY", ["LOW", "MEDIUM", "HIGH"]],
    ["SuggestionConfidence", SuggestionConfidence, "SUGGESTION_CONFIDENCE", ["LOW", "HIGH"]],
  ])("numbers %s as the proto does, with 0 UNSPECIFIED", (_name, actual, prefix, values) => {
    expect(actual).toEqual({
      [`${prefix}_UNSPECIFIED`]: 0,
      ...Object.fromEntries(values.map((value, index) => [`${prefix}_${value}`, index + 1])),
      UNRECOGNIZED: -1,
    });
  });

  it("numbers RuleProblemCode as the proto does, with warnings from 20", () => {
    expect(RuleProblemCode).toEqual({
      RULE_PROBLEM_CODE_UNSPECIFIED: 0,
      RULE_PROBLEM_CODE_SYNTAX: 1,
      RULE_PROBLEM_CODE_UNKNOWN_FIELD: 2,
      RULE_PROBLEM_CODE_UNKNOWN_FUNCTION: 3,
      RULE_PROBLEM_CODE_NOT_BOOLEAN: 4,
      RULE_PROBLEM_CODE_TOO_COMPLEX: 5,
      RULE_PROBLEM_CODE_DUPLICATE_KEY: 6,
      RULE_PROBLEM_CODE_INVALID_RULE: 7,
      RULE_PROBLEM_CODE_BUNDLE_TOO_LARGE: 8,
      RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT: 20,
      RULE_PROBLEM_CODE_ALLOW_HAS_NO_EFFECT: 21,
      RULE_PROBLEM_CODE_IMPOSSIBLE_VALUE: 22,
      UNRECOGNIZED: -1,
    });
  });

  it("has no can_receive_pii field in LabelSuggestion, so a scan cannot grant it", () => {
    const decoded = LabelSuggestion.decode(new Uint8Array(0));

    expect(Object.keys(decoded).sort()).toEqual([
      "confidence",
      "readsPrivate",
      "readsUntrusted",
      "sendsExternal",
      "writesData",
    ]);
  });
});

describe("pinned wire format", () => {
  it.each<[number, keyof typeof Verdict]>([
    [1, "VERDICT_ALLOW"],
    [2, "VERDICT_BLOCK"],
    [3, "VERDICT_REQUIRE_APPROVAL"],
  ])("reads verdict from field 1, where %i is %s", (number, name) => {
    const bytes = new BinaryWriter().uint32(8).int32(number).finish();

    expect(EvaluateResponse.decode(bytes).verdict).toBe(Verdict[name]);
  });

  it.each<[number, keyof typeof RuleAction]>([
    [1, "RULE_ACTION_ALLOW"],
    [2, "RULE_ACTION_BLOCK"],
    [3, "RULE_ACTION_REQUIRE_APPROVAL"],
    [4, "RULE_ACTION_LOG_ONLY"],
  ])("reads a rule's action number %i as %s", (number, name) => {
    const rule = new BinaryWriter().uint32(32).int32(number).finish();
    const match = new BinaryWriter().uint32(16).int32(number).finish();

    expect(PolicyRule.decode(rule).action).toBe(RuleAction[name]);
    expect(RuleMatch.decode(match).action).toBe(RuleAction[name]);
  });

  it("reads the session flags from fields 2 and 3", () => {
    const bytes = new BinaryWriter().uint32(16).bool(true).uint32(24).bool(false).finish();

    expect(SessionContext.decode(bytes)).toMatchObject({
      readPrivate: true,
      readUntrusted: false,
    });
  });

  it.each<[keyof ToolLabels, number]>([
    ["readsPrivate", 1],
    ["readsUntrusted", 2],
    ["sendsExternal", 3],
    ["writesData", 4],
    ["canReceivePii", 5],
  ])("reads the tool label %s from field %i", (label, fieldNumber) => {
    const bytes = new BinaryWriter()
      .uint32(fieldNumber << 3)
      .bool(true)
      .finish();

    const set = Object.entries(ToolLabels.decode(bytes)).filter(([, value]) => value === true);

    expect(set).toEqual([[label, true]]);
  });

  it("reads the labels of a tool call from field 5", () => {
    const labels = new BinaryWriter().uint32(24).bool(true).finish();
    const bytes = new BinaryWriter().uint32(42).bytes(labels).finish();

    expect(ToolCall.decode(bytes).labels?.sendsExternal).toBe(true);
  });
});

function loadedSources(entry: URL): Map<string, string> {
  const sources = new Map<string, string>();
  const pending = [entry];
  for (let url = pending.pop(); url !== undefined; url = pending.pop()) {
    const source = readFileSync(url, "utf8");
    sources.set(url.pathname, source);
    for (const [, specifier = ""] of source.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
      if (specifier.startsWith(".") && !sources.has(new URL(specifier, url).pathname)) {
        pending.push(new URL(specifier, url));
      }
    }
  }
  return sources;
}

describe("the @vetoflux/proto/policy export", () => {
  it("is declared in the package exports", () => {
    const manifest: unknown = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    );

    expect(manifest).toMatchObject({ exports: { "./policy": "./src/policy.ts" } });
  });

  it("loads no gRPC library, so a reader of the messages does not pull one in", () => {
    const sources = loadedSources(new URL("../src/policy.ts", import.meta.url));

    const files = [...sources.keys()].join("\n");
    expect(files).toContain("/gen/ts/vetoflux/policy/v1/policy_engine.ts");
    expect(files).toContain("/gen/ts/vetoflux/policy/v1/policy_bundle.ts");
    for (const source of sources.values()) {
      expect(source).not.toMatch(/(?:from|import)\s*\(?\s*"[^".]*grpc/i);
    }
  });

  it("loads by package name under Node's own type stripping", () => {
    const script = `const m = await import("@vetoflux/proto/policy");
      console.log(typeof m.EvaluateRequest.decode);`;

    const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: new URL("..", import.meta.url),
      encoding: "utf8",
    });

    expect(output.trim()).toBe("function");
  });
});
