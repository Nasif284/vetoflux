import { status } from "@grpc/grpc-js";
import { sha256 } from "@vetoflux/crypto";
import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { RuleProblemCode, type ValidatePolicyResponse } from "@vetoflux/proto/policy";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import type { IPolicyRuleInput } from "../../src/modules/policies/application/ports/use-cases/update-draft.use-case.port.ts";
import { PolicyWarnings } from "../../src/modules/policies/domain/enums/policy-warning.enum.ts";
import { RuleActions } from "../../src/modules/policies/domain/enums/rule-action.enum.ts";
import { RuleProblems } from "../../src/modules/policies/domain/enums/rule-problem.enum.ts";
import { PoliciesErrors } from "../../src/modules/policies/domain/errors/policies.errors.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aRuleInput } from "../builders/policy-draft.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import {
  bundleOf,
  LoopbackPolicyEngine,
  validAnswerTo,
  type ValidateReply,
} from "../fakes/policies/services/loopback-policy-engine.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { requireUrl } from "../integration/upstreams/upstreams-seed.ts";
import { call, propertyNames } from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import {
  dataOf,
  WorkspaceWorld,
  type IErrorBody,
  type InjectResponse,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

interface IDraftBody {
  id: string;
  versionNo: number;
  version: number;
  validatedAt: string | null;
}

interface IValidationBody {
  versionNo: number;
  version: number;
  validatedAt: string;
  warnings: {
    code: string;
    ruleKey: string | null;
    line: number | null;
    column: number | null;
  }[];
}

const MISSING_WORKSPACE = "ws_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
const LOG_MESSAGE = "policy validation finished";
const LOG_ERROR = 50;
const PLANTED = {
  expression: 'tool.name == "planted-expression"',
  agentMessage: "planted-agent-message",
  statusText: "planted-status-text",
  problem: "planted-problem-message",
};
const PLANTED_RULE = aRuleInput({
  ruleKey: "planted-rule",
  expression: PLANTED.expression,
  agentMessage: PLANTED.agentMessage,
});

function refusal(
  errors: ValidatePolicyResponse["errors"],
  warnings: ValidatePolicyResponse["warnings"] = [],
): ValidateReply {
  return {
    response: {
      valid: false,
      errors,
      warnings,
      compiledBundle: Buffer.alloc(0),
      bundleHash: Buffer.alloc(0),
    },
  };
}

function wireProblem(ruleKey: string, code: RuleProblemCode, line = 0, column = 0) {
  return { ruleKey, code, line, column, message: PLANTED.problem };
}

describe("policy validation e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let engine: LoopbackPolicyEngine;
  let app: NestFastifyApplication;
  let world: WorkspaceWorld;
  let logs: CapturedLogDestination;
  let owner: ITestUser;
  let workspace: IWorkspaceBody;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    engine = await LoopbackPolicyEngine.start();
    const config = aConfig()
      .with({
        DATABASE_URL: requireUrl(urls, "s4_app"),
        POLICY_ENGINE_ADDRESS: engine.address,
      })
      .build();
    logs = new CapturedLogDestination();
    app = await aTestApp().withConfig(config).withLogDestination(logs).build();
    world = new WorkspaceWorld(app, admin, config);
    owner = await world.signUp();
    workspace = await world.createWorkspace(owner);
  });

  afterEach(async () => {
    try {
      await app.close();
    } finally {
      engine.stop();
    }
  });

  function draftPath(workspaceId = workspace.id): string {
    return `/workspaces/${workspaceId}/policies/draft`;
  }

  async function validate(
    user: ITestUser | null = owner,
    workspaceId = workspace.id,
  ): Promise<InjectResponse> {
    return await call(world, user, "POST", `${draftPath(workspaceId)}/validate`);
  }

  async function readDraft(user = owner, workspaceId = workspace.id): Promise<IDraftBody> {
    const response = await call(world, user, "GET", draftPath(workspaceId));
    expect(response.statusCode).toBe(200);
    return dataOf<IDraftBody>(response);
  }

  async function save(
    rules: readonly IPolicyRuleInput[],
    version: number,
    user = owner,
    workspaceId = workspace.id,
  ): Promise<void> {
    const response = await call(world, user, "PUT", draftPath(workspaceId), { version, rules });
    expect(response.statusCode).toBe(200);
  }

  async function aDraft(
    rules: readonly IPolicyRuleInput[] = [aRuleInput()],
    user = owner,
    workspaceId = workspace.id,
  ): Promise<IDraftBody> {
    const created = await call(world, user, "POST", draftPath(workspaceId), {});
    expect(created.statusCode).toBe(201);
    await save(rules, 1, user, workspaceId);
    return readDraft(user, workspaceId);
  }

  async function storedBundle(draft: IDraftBody) {
    const rows = await admin.$queryRaw<{ bundle: Uint8Array | null; hash: Uint8Array | null }[]>`
      SELECT compiled_bundle AS "bundle", bundle_hash AS "hash" FROM policy_versions
      WHERE id = ${draft.id.replace("pol_", "")}::uuid`;
    return rows[0];
  }

  async function assertUnvalidated(): Promise<void> {
    const draft = await readDraft();
    expect(draft.validatedAt).toBeNull();
    expect(await storedBundle(draft)).toEqual({ bundle: null, hash: null });
  }

  function validationLines(): Record<string, unknown>[] {
    return logs.entries().filter((line) => line["msg"] === LOG_MESSAGE);
  }

  function errorOf(response: InjectResponse, statusCode: number, code: string): IErrorBody {
    expect(response.statusCode).toBe(statusCode);
    const body = response.json<IErrorBody>();
    expect(body.error.code).toBe(code);
    return body;
  }

  function assertNothingPlanted(...responses: InjectResponse[]): void {
    const text = [...logs.lines(), ...responses.map((response) => response.body)].join("\n");
    for (const planted of Object.values(PLANTED)) {
      expect(text).not.toContain(planted);
    }
    expect(text).not.toContain("planted-expression");
  }

  describe("who may validate", () => {
    it("answers 401 without a token", async () => {
      await aDraft();

      expect((await validate(null)).statusCode).toBe(401);
      expect(engine.received).toEqual([]);
    });

    it.each(["owner", "admin"])("the role %s may validate", async (role) => {
      await aDraft();
      const user = role === "owner" ? owner : await world.joinAs(owner, workspace, role);

      expect((await validate(user)).statusCode).toBe(200);
    });

    it.each(["approver", "viewer"])("the role %s gets 403 and S2 no request", async (role) => {
      const member = await world.joinAs(owner, workspace, role);
      await aDraft();

      errorOf(await validate(member), 403, ErrorCodes.FORBIDDEN);

      expect(engine.received).toEqual([]);
      await assertUnvalidated();
    });

    it("a person outside the workspace gets the same 403 as for an unknown one", async () => {
      const stranger = await world.signUp();
      await world.createWorkspace(stranger);
      await aDraft();

      const foreign = errorOf(await validate(stranger), 403, ErrorCodes.FORBIDDEN);
      const missing = errorOf(
        await validate(stranger, MISSING_WORKSPACE),
        403,
        ErrorCodes.FORBIDDEN,
      );

      expect(foreign.message).toBe(missing.message);
      expect(engine.received).toEqual([]);
      await assertUnvalidated();
    });

    it("validating in workspace A never touches the draft of workspace B", async () => {
      const ownerB = await world.signUp();
      const workspaceB = await world.createWorkspace(ownerB);
      const draftA = await aDraft([aRuleInput({ ruleKey: "rule-of-a" })]);
      const draftB = await aDraft([aRuleInput({ ruleKey: "rule-of-b" })], ownerB, workspaceB.id);

      expect((await validate()).statusCode).toBe(200);

      expect(engine.received.map(({ request }) => request.policyVersionId)).toEqual([
        draftA.id.replace("pol_", ""),
      ]);
      expect(engine.received[0]?.request.rules.map((rule) => rule.key)).toEqual(["rule-of-a"]);
      expect(await readDraft(ownerB, workspaceB.id)).toEqual(draftB);
      expect(await storedBundle(draftB)).toEqual({ bundle: null, hash: null });
    });
  });

  describe("what cannot be validated", () => {
    it("answers 404 without a draft", async () => {
      errorOf(await validate(), 404, ErrorCodes.NOT_FOUND);

      expect(engine.received).toEqual([]);
    });

    it("answers 422 without an enabled rule, and S2 gets no request", async () => {
      await aDraft([aRuleInput({ isEnabled: false })]);

      const body = errorOf(await validate(), 422, ErrorCodes.RULE_INVALID);

      expect(body.error.details).toEqual([{ field: "rules", rule: ErrorRules.REQUIRED }]);
      expect(engine.received).toEqual([]);
      await assertUnvalidated();
    });
  });

  describe("a valid draft", () => {
    it("stores the bundle, shows validatedAt and answers without bundle or hash", async () => {
      const draft = await aDraft();

      const response = await validate();

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ message: "Policy draft validated." });
      const data = dataOf<IValidationBody>(response);
      expect(data).toEqual({
        versionNo: 1,
        version: 2,
        validatedAt: expect.any(String) as string,
        warnings: [],
      });
      expect((await readDraft()).validatedAt).toBe(data.validatedAt);
      const [received] = engine.received;
      if (received === undefined) {
        throw new Error("S2 got no request");
      }
      const expected = bundleOf(received.request);
      const stored = await storedBundle(draft);
      expect(Buffer.from(stored?.bundle ?? [])).toEqual(expected);
      expect(Buffer.from(stored?.hash ?? [])).toEqual(Buffer.from(sha256(expected)));
      expect(propertyNames(response.json()).filter((name) => /bundle|hash/i.test(name))).toEqual(
        [],
      );
      expect(validationLines()).toHaveLength(1);
      expect(validationLines()[0]).toMatchObject({ result: "ok", version_no: 1, rule_count: 1 });
    });

    it("sends S2 the same request id as the x-request-id response header", async () => {
      await aDraft();

      const response = await validate();

      const requestId = response.headers["x-request-id"];
      expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(engine.received[0]?.request.requestId).toBe(requestId);
      expect(engine.received[0]?.metadata.get("x-vf-request-id")).toEqual([requestId]);
      expect(validationLines()[0]).toMatchObject({ request_id: requestId });
    });

    it("an edit after a validation clears validatedAt", async () => {
      const draft = await aDraft();
      await validate();

      await save([aRuleInput({ name: "Renamed" })], 2);

      expect((await readDraft()).validatedAt).toBeNull();
      expect(await storedBundle(draft)).toEqual({ bundle: null, hash: null });
    });

    it.each([
      [RuleActions.LOG_ONLY, undefined, PolicyWarnings.NO_ENFORCING_RULE, null],
      [
        RuleActions.REQUIRE_APPROVAL,
        "db-owners",
        PolicyWarnings.APPROVALS_NOT_AVAILABLE,
        "block-drop",
      ],
    ])(
      "answers the warnings of S2 and then S4's own, for %s",
      async (action, approvalRoute, code, ruleKey) => {
        await aDraft([aRuleInput({ action, approvalRoute })]);
        engine.script = (request) => ({
          response: validAnswerTo(request, {
            warnings: [
              wireProblem("block-drop", RuleProblemCode.RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT, 1, 7),
              wireProblem("block-drop", RuleProblemCode.RULE_PROBLEM_CODE_ALLOW_HAS_NO_EFFECT),
            ],
          }),
        });

        const response = await validate();

        expect(dataOf<IValidationBody>(response).warnings).toStrictEqual([
          {
            code: PolicyWarnings.UNGUARDED_ARGUMENT,
            ruleKey: "block-drop",
            line: 1,
            column: 7,
          },
          {
            code: PolicyWarnings.ALLOW_HAS_NO_EFFECT,
            ruleKey: "block-drop",
            line: null,
            column: null,
          },
          { code, ruleKey, line: null, column: null },
        ]);
        assertNothingPlanted(response);
      },
    );
  });

  describe("rules S2 refuses", () => {
    it("answers 422 with rule, line and column, and no line or column when S2 sends 0", async () => {
      await aDraft([PLANTED_RULE, aRuleInput({ ruleKey: "first", priority: 1 })]);
      engine.script = () =>
        refusal([
          wireProblem("planted-rule", RuleProblemCode.RULE_PROBLEM_CODE_SYNTAX, 2, 9),
          wireProblem("first", RuleProblemCode.RULE_PROBLEM_CODE_UNKNOWN_FIELD),
        ]);

      const response = await validate();

      const body = errorOf(response, 422, ErrorCodes.RULE_INVALID);
      expect(body.error.details).toStrictEqual([
        { field: "rules.1.expression", rule: RuleProblems.SYNTAX, line: 2, column: 9 },
        { field: "rules.0.expression", rule: RuleProblems.UNKNOWN_FIELD },
      ]);
      await assertUnvalidated();
      expect(validationLines()).toHaveLength(1);
      expect(validationLines()[0]).toMatchObject({
        result: ErrorCodes.RULE_INVALID,
        problem_count: 2,
      });
      assertNothingPlanted(response);
    });
  });

  describe("S2 fails", () => {
    async function assertUnavailable(message: string): Promise<InjectResponse> {
      const response = await validate();

      const body = errorOf(response, 503, ErrorCodes.DEPENDENCY_UNAVAILABLE);
      expect(body.message).toBe(message);
      await assertUnvalidated();
      expect(validationLines()).toHaveLength(1);
      expect(validationLines()[0]).toMatchObject({ result: ErrorCodes.DEPENDENCY_UNAVAILABLE });
      assertNothingPlanted(response);
      return response;
    }

    it("answers 503 when S2 is unreachable", async () => {
      await aDraft([PLANTED_RULE]);
      engine.stop();

      await assertUnavailable(PoliciesErrors.policyEngineUnavailable().message);
    });

    it("answers 503 for any other gRPC error, without S2's text", async () => {
      await aDraft([PLANTED_RULE]);
      engine.script = () => ({ status: status.INTERNAL, details: PLANTED.statusText });

      await assertUnavailable(PoliciesErrors.policyEngineUnavailable().message);
    });

    it("answers 503 with its own message when S2 takes too long", async () => {
      await aDraft([PLANTED_RULE]);
      engine.script = () => ({ status: status.DEADLINE_EXCEEDED, details: PLANTED.statusText });

      await assertUnavailable(PoliciesErrors.validationTooSlow().message);
    });

    it("answers 503 for a wrong hash and logs it at error", async () => {
      await aDraft([PLANTED_RULE]);
      engine.script = (request) => ({
        response: validAnswerTo(request, { bundleHash: Buffer.alloc(32, 1) }),
      });

      await assertUnavailable(PoliciesErrors.policyEngineUnavailable().message);

      expect(validationLines()[0]).toMatchObject({
        level: LOG_ERROR,
        answer_problem: "bundle_hash",
      });
    });
  });

  it("answers 409 and saves nothing when the draft is edited while S2 answers", async () => {
    await aDraft();
    engine.script = async (request) => {
      await save([aRuleInput({ name: "Edited meanwhile" })], 2);
      return { response: validAnswerTo(request) };
    };

    const body = errorOf(await validate(), 409, ErrorCodes.VERSION_CONFLICT);

    expect(body.message).toBe(PoliciesErrors.draftChangedDuringValidation().message);
    await assertUnvalidated();
    expect(validationLines()).toHaveLength(1);
  });

  describe("limits", () => {
    it("refuses the eleventh validation in a minute with Retry-After", async () => {
      await aDraft();
      for (let i = 0; i < 10; i += 1) {
        expect((await validate()).statusCode).toBe(200);
      }

      const response = await validate();

      errorOf(response, 429, ErrorCodes.RATE_LIMITED);
      expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
      expect(engine.received).toHaveLength(10);
      expect(validationLines()).toHaveLength(11);
    });

    it("refuses a second validation at the same time in the workspace", async () => {
      await aDraft();
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let arrived = (): void => undefined;
      const reached = new Promise<void>((resolve) => {
        arrived = resolve;
      });
      engine.script = async (request) => {
        arrived();
        await held;
        return { response: validAnswerTo(request) };
      };
      const first = validate();
      // The first answer ends the wait too, so a missing route fails instead of hanging.
      await Promise.race([reached, first]);

      const second = await validate();
      release();

      errorOf(second, 429, ErrorCodes.RATE_LIMITED);
      expect(second.headers["retry-after"]).toBe("5");
      expect((await first).statusCode).toBe(200);
      expect(engine.received).toHaveLength(1);
      expect(validationLines()).toHaveLength(2);
    });
  });
});
