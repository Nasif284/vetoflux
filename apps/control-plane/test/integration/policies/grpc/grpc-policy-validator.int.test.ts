import { createServer, type AddressInfo } from "node:net";
import { inspect } from "node:util";
import { credentials, Metadata, status, type ChannelCredentials } from "@grpc/grpc-js";
import { sha256 } from "@vetoflux/crypto";
import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import {
  RuleAction,
  RuleProblemCode,
  type RuleProblem as WireProblem,
} from "@vetoflux/proto/policy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IPolicyToValidate } from "../../../../src/modules/policies/application/ports/services/policy-validator.port.ts";
import { PolicyWarnings } from "../../../../src/modules/policies/domain/enums/policy-warning.enum.ts";
import { RuleActions } from "../../../../src/modules/policies/domain/enums/rule-action.enum.ts";
import { RuleProblems } from "../../../../src/modules/policies/domain/enums/rule-problem.enum.ts";
import { PoliciesErrors } from "../../../../src/modules/policies/domain/errors/policies.errors.ts";
import { PolicyVersionNo } from "../../../../src/modules/policies/domain/value-objects/policy-version-no.value-object.ts";
import { GrpcPolicyValidator } from "../../../../src/modules/policies/infrastructure/services/grpc/grpc-policy-validator.ts";
import {
  bundleOf,
  LoopbackPolicyEngine,
  validAnswerTo,
  type ValidateReply,
} from "../../../fakes/policies/services/loopback-policy-engine.ts";
import { aRule, SCOPE_A, SCOPE_B, versionId } from "../policies-seed.ts";

const TIMEOUT_MS = 2_000;
const REQUEST_ID = "66666666-6666-4666-8666-666666666666";
const PROXY_VARIABLES = ["grpc_proxy", "http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"];
const NO_PROXY_VARIABLES = ["no_grpc_proxy", "no_proxy", "NO_PROXY"];
const FAILED_STATUSES = Object.values(status).filter(
  (value): value is status => typeof value === "number" && value !== status.OK,
);
const PLANTED = {
  text: "planted-server-text",
  metadata: "planted-metadata-value",
  problem: "planted-problem-message",
  expression: 'tool.name == "planted-expression"',
  agentMessage: "planted-agent-message",
};

let engine: LoopbackPolicyEngine;
let validators: GrpcPolicyValidator[];

beforeEach(async () => {
  validators = [];
  engine = await LoopbackPolicyEngine.start();
});

afterEach(() => {
  try {
    validators.forEach((validator) => {
      validator.close();
    });
  } finally {
    engine.stop();
  }
});

function aValidator(
  options: { address?: string; credentials?: ChannelCredentials; timeoutMs?: number } = {},
): GrpcPolicyValidator {
  const validator = new GrpcPolicyValidator({
    address: engine.address,
    credentials: credentials.createInsecure(),
    timeoutMs: TIMEOUT_MS,
    ...options,
  });
  validators.push(validator);
  return validator;
}

function aPolicy(overrides: Partial<IPolicyToValidate> = {}): IPolicyToValidate {
  return {
    requestId: REQUEST_ID,
    workspaceId: SCOPE_A.workspaceId,
    versionId: versionId(1),
    versionNo: PolicyVersionNo.create(3),
    rules: [aRule(1), aRule(2, { priority: 200 })],
    ...overrides,
  };
}

function wireProblem(overrides: Partial<WireProblem> = {}): WireProblem {
  return {
    ruleKey: "rule-1",
    code: RuleProblemCode.RULE_PROBLEM_CODE_SYNTAX,
    line: 2,
    column: 7,
    message: PLANTED.problem,
    ...overrides,
  };
}

function refusing(errors: WireProblem[], warnings: WireProblem[] = []): void {
  engine.script = (request) => ({
    response: validAnswerTo(request, {
      valid: false,
      errors,
      warnings,
      compiledBundle: Buffer.alloc(0),
      bundleHash: Buffer.alloc(0),
    }),
  });
}

async function failureOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error("the call did not reject");
}

function expectFailure(error: unknown, expected: DomainError, statusName: string): void {
  if (!isDomainError(error)) {
    throw new Error(`not a DomainError: ${inspect(error)}`);
  }
  expect(error.code).toBe(ErrorCodes.DEPENDENCY_UNAVAILABLE);
  expect(error.message).toBe(expected.message);
  expect(error.cause).toMatchObject({ code: statusName });
  expect((error.cause as Error).constructor.name).toBe("PolicyEngineCallError");
}

function expectUnavailable(error: unknown, statusName = "UNAVAILABLE"): void {
  expectFailure(error, PoliciesErrors.policyEngineUnavailable(), statusName);
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe("GrpcPolicyValidator request", () => {
  it("sends the ids, the version number and every field of every rule", async () => {
    const full = aRule(1, {
      priority: 5,
      expression: "tool.writes_data",
      action: RuleActions.REQUIRE_APPROVAL,
      approvalRoute: "finance",
      agentMessage: "Ask a person first.",
    });

    await aValidator().validate(aPolicy({ rules: [full, aRule(2)] }));

    expect(engine.received.map((received) => received.request)).toEqual([
      {
        requestId: REQUEST_ID,
        workspaceId: SCOPE_A.workspaceId.value,
        policyVersionId: versionId(1).value,
        policyVersionNo: 3,
        rules: [
          {
            key: "rule-1",
            priority: 5,
            expression: "tool.writes_data",
            action: RuleAction.RULE_ACTION_REQUIRE_APPROVAL,
            approvalRoute: "finance",
            agentMessage: "Ask a person first.",
            isEnabled: true,
          },
          {
            key: "rule-2",
            priority: 100,
            expression: 'tool.name == "run_query"',
            action: RuleAction.RULE_ACTION_BLOCK,
            approvalRoute: "",
            agentMessage: "",
            isEnabled: true,
          },
        ],
      },
    ]);
  });

  it.each([
    [RuleActions.ALLOW, RuleAction.RULE_ACTION_ALLOW],
    [RuleActions.BLOCK, RuleAction.RULE_ACTION_BLOCK],
    [RuleActions.REQUIRE_APPROVAL, RuleAction.RULE_ACTION_REQUIRE_APPROVAL],
    [RuleActions.LOG_ONLY, RuleAction.RULE_ACTION_LOG_ONLY],
  ])("sends the action %s", async (action, expected) => {
    const route = action === RuleActions.REQUIRE_APPROVAL ? { approvalRoute: "finance" } : {};

    await aValidator().validate(aPolicy({ rules: [aRule(1, { action, ...route })] }));

    expect(engine.received[0]?.request.rules[0]?.action).toBe(expected);
  });

  it("sends the request id and workspace id once each as metadata, equal to the body", async () => {
    await aValidator().validate(aPolicy());

    const metadata = engine.received[0]?.metadata;
    expect(metadata?.get("x-vf-request-id")).toEqual([REQUEST_ID]);
    expect(metadata?.get("x-vf-workspace-id")).toEqual([SCOPE_A.workspaceId.value]);
  });
});

describe("GrpcPolicyValidator passes the answer on unchecked", () => {
  it("gives the bytes, both hashes and the decoded content", async () => {
    const answer = await aValidator().validate(aPolicy());

    const request = engine.received[0]?.request;
    if (request === undefined) {
      throw new Error("the server got no request");
    }
    const bytes = bundleOf(request);
    expect(answer.isValid).toBe(true);
    expect(answer.errors).toEqual([]);
    expect(answer.warnings).toEqual([]);
    expect(Buffer.from(answer.bundle.bytes)).toEqual(bytes);
    expect(Buffer.from(answer.bundle.statedHash)).toEqual(Buffer.from(sha256(bytes)));
    expect(Buffer.from(answer.bundle.computedHash)).toEqual(Buffer.from(sha256(bytes)));
    const rule = {
      expression: 'tool.name == "run_query"',
      action: RuleActions.BLOCK,
      approvalRoute: "",
      agentMessage: "",
      isEnabled: true,
    };
    expect(answer.bundle.content).toEqual({
      formatVersion: 1,
      workspaceId: SCOPE_A.workspaceId.value,
      policyVersionId: versionId(1).value,
      policyVersionNo: 3,
      rules: [
        { ...rule, key: "rule-1", priority: 100 },
        { ...rule, key: "rule-2", priority: 200 },
      ],
    });
  });

  it("computes the hash itself when the policy engine states another one", async () => {
    const stated = Buffer.alloc(32, 9);
    engine.script = (request) => ({
      response: validAnswerTo(request, { bundleHash: stated }),
    });

    const { bundle } = await aValidator().validate(aPolicy());

    expect(Buffer.from(bundle.statedHash)).toEqual(stated);
    expect(Buffer.from(bundle.computedHash)).toEqual(Buffer.from(sha256(bundle.bytes)));
  });

  it("gives a null action for one that S4 does not know", async () => {
    engine.script = (request) => ({
      response: validAnswerTo(request, {
        compiledBundle: bundleOf(request, {
          rules: request.rules.map((rule) => ({ ...rule, action: 0 })),
        }),
      }),
    });

    const { bundle } = await aValidator().validate(aPolicy());

    expect(bundle.content?.rules.map((rule) => rule.action)).toEqual([null, null]);
  });

  it("refuses an answer over 1 MiB without reading it", async () => {
    engine.script = (request) => ({
      response: validAnswerTo(request, { compiledBundle: Buffer.alloc(1024 * 1024) }),
    });

    await expect(aValidator().validate(aPolicy())).rejects.toMatchObject({
      cause: { code: "RESOURCE_EXHAUSTED" },
    });
  });

  it("gives null content for bytes that are not a PolicyBundle", async () => {
    const bytes = Buffer.alloc(16, 0xff);
    engine.script = (request) => ({
      response: validAnswerTo(request, { compiledBundle: bytes }),
    });

    const answer = await aValidator().validate(aPolicy());

    expect(answer.bundle.content).toBeNull();
    expect(Buffer.from(answer.bundle.bytes)).toEqual(bytes);
    expect(Buffer.from(answer.bundle.computedHash)).toEqual(Buffer.from(sha256(bytes)));
  });

  it("passes on the content of another workspace as it is", async () => {
    engine.script = (request) => ({
      response: validAnswerTo(request, {
        compiledBundle: bundleOf(request, { workspaceId: SCOPE_B.workspaceId.value }),
      }),
    });

    const answer = await aValidator().validate(aPolicy());

    expect(answer.bundle.content?.workspaceId).toBe(SCOPE_B.workspaceId.value);
  });

  it("passes on an invalid answer with no bytes", async () => {
    refusing([wireProblem()]);

    const answer = await aValidator().validate(aPolicy());

    expect(answer.isValid).toBe(false);
    expect(answer.errors).toHaveLength(1);
    expect(answer.bundle.bytes).toHaveLength(0);
  });
});

describe("GrpcPolicyValidator problems", () => {
  it.each([
    [RuleProblemCode.RULE_PROBLEM_CODE_SYNTAX, RuleProblems.SYNTAX],
    [RuleProblemCode.RULE_PROBLEM_CODE_UNKNOWN_FIELD, RuleProblems.UNKNOWN_FIELD],
    [RuleProblemCode.RULE_PROBLEM_CODE_UNKNOWN_FUNCTION, RuleProblems.UNKNOWN_FUNCTION],
    [RuleProblemCode.RULE_PROBLEM_CODE_NOT_BOOLEAN, RuleProblems.NOT_BOOLEAN],
    [RuleProblemCode.RULE_PROBLEM_CODE_TOO_COMPLEX, RuleProblems.TOO_COMPLEX],
    [RuleProblemCode.RULE_PROBLEM_CODE_DUPLICATE_KEY, RuleProblems.DUPLICATE_KEY],
    [RuleProblemCode.RULE_PROBLEM_CODE_INVALID_RULE, RuleProblems.INVALID_RULE],
    [RuleProblemCode.RULE_PROBLEM_CODE_BUNDLE_TOO_LARGE, RuleProblems.BUNDLE_TOO_LARGE],
  ])("reads error code %i as %s", async (code, expected) => {
    refusing([wireProblem({ code })]);

    const answer = await aValidator().validate(aPolicy());

    expect(answer.errors).toEqual([{ ruleKey: "rule-1", code: expected, line: 2, column: 7 }]);
  });

  it.each([
    [RuleProblemCode.RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT, PolicyWarnings.UNGUARDED_ARGUMENT],
    [RuleProblemCode.RULE_PROBLEM_CODE_ALLOW_HAS_NO_EFFECT, PolicyWarnings.ALLOW_HAS_NO_EFFECT],
    [RuleProblemCode.RULE_PROBLEM_CODE_IMPOSSIBLE_VALUE, PolicyWarnings.IMPOSSIBLE_VALUE],
  ])("reads warning code %i as %s", async (code, expected) => {
    engine.script = (request) => ({
      response: validAnswerTo(request, { warnings: [wireProblem({ code })] }),
    });

    const answer = await aValidator().validate(aPolicy());

    expect(answer.warnings).toEqual([{ ruleKey: "rule-1", code: expected, line: 2, column: 7 }]);
  });

  it("keeps an empty rule key and a line and column of 0", async () => {
    refusing([
      wireProblem({
        ruleKey: "",
        code: RuleProblemCode.RULE_PROBLEM_CODE_BUNDLE_TOO_LARGE,
        line: 0,
        column: 0,
      }),
    ]);

    const answer = await aValidator().validate(aPolicy());

    expect(answer.errors).toEqual([
      { ruleKey: "", code: RuleProblems.BUNDLE_TOO_LARGE, line: 0, column: 0 },
    ]);
  });

  it.each([
    ["the unset code", RuleProblemCode.RULE_PROBLEM_CODE_UNSPECIFIED],
    ["an unknown number", 99 as RuleProblemCode],
    ["a warning's code", RuleProblemCode.RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT],
  ])("gives a null code for an error with %s", async (_name, code) => {
    refusing([wireProblem({ code })]);

    const answer = await aValidator().validate(aPolicy());

    expect(answer.errors.map((error) => error.code)).toEqual([null]);
  });

  it.each([
    ["the unset code", RuleProblemCode.RULE_PROBLEM_CODE_UNSPECIFIED],
    ["an unknown number", 99 as RuleProblemCode],
    ["an error's code", RuleProblemCode.RULE_PROBLEM_CODE_SYNTAX],
  ])("gives a null code for a warning with %s", async (_name, code) => {
    engine.script = (request) => ({
      response: validAnswerTo(request, { warnings: [wireProblem({ code })] }),
    });

    const answer = await aValidator().validate(aPolicy());

    expect(answer.warnings.map((warning) => warning.code)).toEqual([null]);
  });

  it("never passes on the policy engine's message text", async () => {
    refusing(
      [wireProblem()],
      [wireProblem({ code: RuleProblemCode.RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT })],
    );

    const answer = await aValidator().validate(aPolicy());

    expect(inspect(answer, { depth: 10 })).not.toContain(PLANTED.problem);
  });
});

describe("GrpcPolicyValidator failures", () => {
  it("says the rules take too long when the policy engine answers DEADLINE_EXCEEDED", async () => {
    engine.script = () => ({ status: status.DEADLINE_EXCEEDED });

    const error = await failureOf(aValidator().validate(aPolicy()));

    expectFailure(error, PoliciesErrors.validationTooSlow(), "DEADLINE_EXCEEDED");
    expect(engine.received).toHaveLength(1);
  });

  it("says the rules take too long when no answer comes in time", async () => {
    engine.script = () => ({ silent: true });
    const startedAt = performance.now();

    const error = await failureOf(aValidator({ timeoutMs: 300 }).validate(aPolicy()));

    expectFailure(error, PoliciesErrors.validationTooSlow(), "DEADLINE_EXCEEDED");
    expect(performance.now() - startedAt).toBeLessThan(1_500);
    expect(engine.received).toHaveLength(1);
  });

  it.each(FAILED_STATUSES.filter((code) => code !== status.DEADLINE_EXCEEDED))(
    "rejects as unavailable after one request for status %i",
    async (code) => {
      engine.script = () => ({ status: code });

      const error = await failureOf(aValidator().validate(aPolicy()));

      expectUnavailable(error, status[code]);
      expect(engine.received).toHaveLength(1);
    },
  );

  const metadata = new Metadata();
  metadata.set("x-planted", PLANTED.metadata);

  it.each<[string, ValidateReply]>([
    ["an internal error", { status: status.INTERNAL, details: PLANTED.text, metadata }],
    ["a refused argument", { status: status.INVALID_ARGUMENT, details: PLANTED.text, metadata }],
    ["a late answer", { silent: true }],
  ])("holds nothing of the server or the rules after %s", async (_name, failure) => {
    refusing([wireProblem()]);
    const validator = aValidator({ timeoutMs: 500 });
    const policy = aPolicy({
      rules: [aRule(1, { expression: PLANTED.expression, agentMessage: PLANTED.agentMessage })],
    });
    await validator.validate(policy);
    engine.script = () => failure;

    const error = await failureOf(validator.validate(policy));

    expect(isDomainError(error)).toBe(true);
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

describe("GrpcPolicyValidator connections", () => {
  it("rejects as unavailable when no server is listening", async () => {
    const address = `127.0.0.1:${String(await freePort())}`;

    const error = await failureOf(aValidator({ address }).validate(aPolicy()));

    expectUnavailable(error);
  });

  it("sends nothing to a server without TLS when TLS is required", async () => {
    const validator = aValidator({ credentials: credentials.createSsl() });

    const error = await failureOf(validator.validate(aPolicy()));

    expectUnavailable(error);
    expect(engine.received).toHaveLength(0);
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
      await expect(aValidator().validate(aPolicy())).resolves.toMatchObject({ isValid: true });
      expect(proxied).toBe(0);
    } finally {
      vi.unstubAllEnvs();
      await new Promise((resolve) => proxy.close(resolve));
    }
  });

  it("works again soon after the server was down", { timeout: 8_000 }, async () => {
    const validator = aValidator();
    await validator.validate(aPolicy());
    const { port } = engine;
    engine.stop();
    const downUntil = performance.now() + 2_500;
    while (performance.now() < downUntil) {
      expectUnavailable(await failureOf(validator.validate(aPolicy())));
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    engine = await LoopbackPolicyEngine.start(port);

    await vi.waitFor(
      async () => {
        await expect(validator.validate(aPolicy())).resolves.toMatchObject({ isValid: true });
      },
      { timeout: 2_500, interval: 100 },
    );
  });
});
