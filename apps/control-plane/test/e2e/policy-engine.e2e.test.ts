import { randomUUID } from "node:crypto";
import { credentials, Metadata, status, type ServiceError } from "@grpc/grpc-js";
import { sha256 } from "@vetoflux/crypto";
import { ErrorCodes } from "@vetoflux/errors";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  AgentEnvironment,
  EvaluationMode,
  PolicyEngineClient,
  Verdict,
  type EvaluateRequest,
  type EvaluateResponse,
} from "@vetoflux/proto/policy";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import type { IPolicyRuleInput } from "../../src/modules/policies/application/ports/use-cases/update-draft.use-case.port.ts";
import { PolicyWarnings } from "../../src/modules/policies/domain/enums/policy-warning.enum.ts";
import {
  RuleActions,
  type RuleAction,
} from "../../src/modules/policies/domain/enums/rule-action.enum.ts";
import { RuleProblems } from "../../src/modules/policies/domain/enums/rule-problem.enum.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aRuleInput } from "../builders/policy-draft.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { requireUrl } from "../integration/upstreams/upstreams-seed.ts";
import { call } from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import { startPolicyEngine, type IPolicyEngineProcess } from "./fixtures/policy-engine-process.ts";
import {
  dataOf,
  pageOf,
  WorkspaceWorld,
  type IErrorBody,
  type InjectResponse,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

interface ITemplateBody {
  id: string;
  key: string;
  expressionTemplate: string;
  parameters: { name: string; type: string }[];
  defaultAction: RuleAction;
}

interface IValidationBody {
  warnings: { code: string; ruleKey: string | null }[];
}

const TOOL_NAME = "run_query";
const PARAMETER_VALUES: Readonly<Record<string, string | number>> = {
  tool: TOOL_NAME,
  limit: 1000,
};
const TEMPLATE_KEYS = [
  "sql-block-drop",
  "sql-block-delete-without-where",
  "refund-limit",
  "pii-block-external",
  "pii-block-india-ids",
  "untrusted-block-writes",
  "production-block-writes",
  "block-tool",
];
// For the templates that read an argument: a harmless call, which has to pass.
const HARMLESS_ARGUMENTS: Readonly<Record<string, object>> = {
  "sql-block-drop": { query: "SELECT 1" },
  "sql-block-delete-without-where": { query: "SELECT 1" },
  "refund-limit": { amount: 1 },
};
const EVALUATE_TIMEOUT_MS = 5_000;
const BUILD_TIMEOUT_MS = 10_000;

/** S2 builds a policy on first use, which can take longer than it gives one verdict. */
async function decided(ask: () => Promise<Verdict>): Promise<Verdict> {
  const deadline = Date.now() + BUILD_TIMEOUT_MS;
  for (;;) {
    try {
      return await ask();
    } catch (error) {
      if ((error as ServiceError).code !== status.DEADLINE_EXCEEDED || Date.now() > deadline) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function filled({ expressionTemplate, parameters }: ITemplateBody): string {
  return parameters.reduce((expression, { name }) => {
    const value = PARAMETER_VALUES[name];
    if (value === undefined) {
      throw new Error(`test setup: no value for the template parameter ${name}`);
    }
    return expression.replaceAll(`{{${name}}}`, JSON.stringify(value));
  }, expressionTemplate);
}

describe("policy validation with the real policy engine", () => {
  const { adminUrl, urls } = inject("postgres");
  let s2: IPolicyEngineProcess;
  let client: PolicyEngineClient;
  let admin: PrismaClient;
  let app: NestFastifyApplication;
  let world: WorkspaceWorld;
  let owner: ITestUser;
  let workspace: IWorkspaceBody;

  beforeAll(async () => {
    admin = createPrismaClient(adminUrl);
    s2 = await startPolicyEngine();
    client = new PolicyEngineClient(s2.address, credentials.createInsecure());
  });

  afterAll(async () => {
    client.close();
    await s2.stop();
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    const config = aConfig()
      .with({ DATABASE_URL: requireUrl(urls, "s4_app"), POLICY_ENGINE_ADDRESS: s2.address })
      .build();
    app = await aTestApp().withConfig(config).build();
    world = new WorkspaceWorld(app, admin, config);
    owner = await world.signUp();
    workspace = await world.createWorkspace(owner);
  });

  afterEach(async () => {
    await app.close();
  });

  function draftPath(): string {
    return `/workspaces/${workspace.id}/policies/draft`;
  }

  async function aDraft(rules: readonly object[]): Promise<string> {
    const created = await call(world, owner, "POST", draftPath(), {});
    expect(created.statusCode).toBe(201);
    const saved = await call(world, owner, "PUT", draftPath(), { version: 1, rules });
    expect(saved.statusCode).toBe(200);
    return dataOf<{ id: string }>(saved).id.replace("pol_", "");
  }

  function validate(): Promise<InjectResponse> {
    return call(world, owner, "POST", `${draftPath()}/validate`);
  }

  async function templates(): Promise<ITemplateBody[]> {
    return pageOf<ITemplateBody>(await call(world, owner, "GET", "/rule-templates")).data;
  }

  async function storedPolicy(id: string): Promise<{ bundle: Buffer; hash: Buffer }> {
    const rows = await admin.$queryRaw<{ bundle: Uint8Array; hash: Uint8Array }[]>`
      SELECT compiled_bundle AS "bundle", bundle_hash AS "hash" FROM policy_versions
      WHERE id = ${id}::uuid`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error("test setup: no such version");
    }
    return { bundle: Buffer.from(row.bundle), hash: Buffer.from(row.hash) };
  }

  async function verdictFor(versionId: string, args: object): Promise<Verdict> {
    const { bundle, hash } = await storedPolicy(versionId);
    const request: EvaluateRequest = {
      requestId: randomUUID(),
      workspaceId: workspace.id.replace("ws_", ""),
      mode: EvaluationMode.EVALUATION_MODE_LIVE,
      policy: { policyVersionId: versionId, bundleHash: hash, bundle },
      agent: {
        id: randomUUID(),
        name: "agent",
        environment: AgentEnvironment.AGENT_ENVIRONMENT_DEVELOPMENT,
      },
      session: { id: "", readPrivate: false, readUntrusted: false },
      toolCall: {
        toolId: randomUUID(),
        toolName: TOOL_NAME,
        upstreamId: randomUUID(),
        upstreamName: "database",
        labels: {
          readsPrivate: false,
          readsUntrusted: false,
          sendsExternal: false,
          writesData: false,
          canReceivePii: false,
        },
        argumentsJson: Buffer.from(JSON.stringify(args)),
      },
    };
    const metadata = new Metadata();
    metadata.set("x-vf-request-id", request.requestId);
    metadata.set("x-vf-workspace-id", request.workspaceId);
    return new Promise((resolve, reject) => {
      client.evaluate(
        request,
        metadata,
        { deadline: new Date(Date.now() + EVALUATE_TIMEOUT_MS) },
        (error: ServiceError | null, response: EvaluateResponse) => {
          if (error === null) {
            resolve(response.verdict);
          } else {
            reject(error);
          }
        },
      );
    });
  }

  it("has exactly the eight seeded templates", async () => {
    expect((await templates()).map((template) => template.key).sort()).toEqual(
      [...TEMPLATE_KEYS].sort(),
    );
  });

  it.each(TEMPLATE_KEYS)(
    "the template %s validates without a warning, and blocks without its argument",
    async (key) => {
      const template = (await templates()).find((item) => item.key === key);
      if (template === undefined) {
        throw new Error(`test setup: no template ${key}`);
      }
      const versionId = await aDraft([
        {
          ...aRuleInput({
            ruleKey: key,
            expression: filled(template),
            action: template.defaultAction,
          }),
          templateId: template.id,
        },
      ]);

      const response = await validate();

      expect(response.statusCode, response.body).toBe(200);
      expect(dataOf<IValidationBody>(response).warnings).toEqual([]);
      const readsAnArgument = template.expressionTemplate.includes("has(args.");
      expect(readsAnArgument).toBe(key in HARMLESS_ARGUMENTS);
      if (readsAnArgument) {
        expect(await decided(() => verdictFor(versionId, {}))).toBe(Verdict.VERDICT_BLOCK);
        const harmless = HARMLESS_ARGUMENTS[key] ?? {};
        expect(await decided(() => verdictFor(versionId, harmless))).toBe(Verdict.VERDICT_ALLOW);
      }
    },
  );

  it("validates rules of all four actions and stores the SHA-256 of the stored bytes", async () => {
    const rules: IPolicyRuleInput[] = [
      aRuleInput({ ruleKey: "blocks", priority: 1 }),
      aRuleInput({ ruleKey: "allows", priority: 2, action: RuleActions.ALLOW }),
      aRuleInput({
        ruleKey: "asks",
        priority: 3,
        action: RuleActions.REQUIRE_APPROVAL,
        approvalRoute: "db-owners",
      }),
      aRuleInput({ ruleKey: "logs", priority: 4, action: RuleActions.LOG_ONLY }),
    ];
    const versionId = await aDraft(rules);

    const response = await validate();

    expect(response.statusCode, response.body).toBe(200);
    expect(dataOf<IValidationBody>(response).warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: PolicyWarnings.APPROVALS_NOT_AVAILABLE, ruleKey: "asks" }),
        expect.objectContaining({ code: PolicyWarnings.ALLOW_HAS_NO_EFFECT, ruleKey: "allows" }),
      ]),
    );
    const { bundle, hash } = await storedPolicy(versionId);
    expect(hash).toEqual(Buffer.from(sha256(bundle)));
  });

  it("names each rule S2 refuses with its place, line and column", async () => {
    await aDraft([
      aRuleInput({ ruleKey: "fine", priority: 1 }),
      aRuleInput({ ruleKey: "broken", priority: 2, expression: "tool.name ==" }),
      aRuleInput({ ruleKey: "unknown", priority: 3, expression: 'tool.nme == "x"' }),
    ]);

    const response = await validate();

    expect(response.statusCode, response.body).toBe(422);
    const { error } = response.json<IErrorBody>();
    expect(error.code).toBe(ErrorCodes.RULE_INVALID);
    expect(error.details).toEqual([
      {
        field: "rules.1.expression",
        rule: RuleProblems.SYNTAX,
        line: 1,
        column: expect.any(Number) as number,
      },
      { field: "rules.2.expression", rule: RuleProblems.UNKNOWN_FIELD, line: 1, column: 6 },
    ]);
  });
});
