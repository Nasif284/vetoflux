import { decodeConfigChanged } from "@vetoflux/events";
import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { PolicyVersionId } from "../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aRuleInput } from "../builders/policy-draft.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { storeBundle } from "../integration/policies/policies-seed.ts";
import { requireUrl } from "../integration/upstreams/upstreams-seed.ts";
import { call, propertyNames, type AnyMethod } from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import {
  dataOf,
  pageOf,
  WorkspaceWorld,
  type IErrorBody,
  type InjectResponse,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

interface IRuleBody {
  ruleKey: string;
  description: string | null;
  priority: number;
  expression: string;
  approvalRoute: string | null;
  templateId: string | null;
}

interface IDraftBody {
  id: string;
  versionNo: number;
  status: string;
  version: number;
  basedOnVersionNo: number | null;
  validatedAt: string | null;
  rules: IRuleBody[];
}

interface ITemplateBody {
  id: string;
  key: string;
  category: string;
  expressionTemplate: string;
  parameters: { name: string; type: string; default: string | number | null }[];
}

const MISSING_WORKSPACE = "ws_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
const SENTINEL = "sentinel-7f3a9c";

const DRAFT_ROUTES: readonly { method: AnyMethod; payload?: object }[] = [
  { method: "GET" },
  { method: "PUT", payload: { version: 1, rules: [] } },
  { method: "DELETE" },
  { method: "POST", payload: {} },
];
const WRITES = DRAFT_ROUTES.filter(({ method }) => method !== "GET");

describe("policies e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  let admin: PrismaClient;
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
        user_external_logins, idempotency_keys, outbox_events, workspaces, users CASCADE`;
    logs = new CapturedLogDestination();
    app = await aTestApp().withConfig(config).withLogDestination(logs).build();
    world = new WorkspaceWorld(app, admin, config);
    owner = await world.signUp();
    workspace = await world.createWorkspace(owner);
  });

  afterEach(async () => {
    await app.close();
  });

  function draft(
    user: ITestUser | null,
    method: AnyMethod,
    payload?: object,
    workspaceId = workspace.id,
  ): Promise<InjectResponse> {
    return call(world, user, method, `/workspaces/${workspaceId}/policies/draft`, payload);
  }

  async function createDraft(user = owner, workspaceId = workspace.id): Promise<IDraftBody> {
    const response = await draft(user, "POST", {}, workspaceId);
    expect(response.statusCode).toBe(201);
    return dataOf<IDraftBody>(response);
  }

  async function savedRules(rules: object[], version = 1): Promise<IDraftBody> {
    const response = await draft(owner, "PUT", { version, rules });
    expect(response.statusCode).toBe(200);
    return dataOf<IDraftBody>(response);
  }

  async function refusal(rules: unknown[]): Promise<IErrorBody["error"]> {
    const response = await draft(owner, "PUT", { version: 1, rules });
    expect(response.statusCode).toBe(400);
    const { error } = response.json<IErrorBody>();
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    return error;
  }

  describe("who may use the draft", () => {
    it.each(DRAFT_ROUTES)("$method without a token answers 401", async ({ method, payload }) => {
      expect((await draft(null, method, payload)).statusCode).toBe(401);
    });

    it("an admin may create, change and discard a draft", async () => {
      const member = await world.joinAs(owner, workspace, "admin");
      await createDraft(member);

      const changed = await draft(member, "PUT", { version: 1, rules: [aRuleInput()] });
      const discarded = await draft(member, "DELETE");

      expect([changed.statusCode, discarded.statusCode]).toEqual([200, 200]);
    });

    it.each(["approver", "viewer"])("the role %s may read but not write", async (role) => {
      const member = await world.joinAs(owner, workspace, role);
      const created = await createDraft();

      for (const { method, payload } of WRITES) {
        const response = await draft(member, method, payload);
        expect(response.statusCode, method).toBe(403);
        expect(response.json<IErrorBody>().error.code).toBe(ErrorCodes.FORBIDDEN);
      }

      const read = await draft(member, "GET");
      expect(read.statusCode).toBe(200);
      expect(dataOf<IDraftBody>(read)).toEqual(created);
    });

    it("a person outside the workspace gets the same 403 as for an unknown one", async () => {
      const stranger = await world.signUp();
      await world.createWorkspace(stranger);
      const created = await createDraft();

      for (const { method, payload } of DRAFT_ROUTES) {
        const foreign = await draft(stranger, method, payload);
        const missing = await draft(stranger, method, payload, MISSING_WORKSPACE);
        expect(foreign.statusCode, method).toBe(403);
        expect(missing.statusCode, method).toBe(403);
        expect(foreign.json<IErrorBody>().error.code).toBe(missing.json<IErrorBody>().error.code);
        expect(foreign.body).not.toContain(created.id);
      }
      expect(dataOf<IDraftBody>(await draft(owner, "GET"))).toEqual(created);
    });
  });

  it("workspace A never sees or changes the draft of workspace B", async () => {
    const ownerB = await world.signUp();
    const workspaceB = await world.createWorkspace(ownerB);
    await createDraft();
    await savedRules([aRuleInput({ ruleKey: "rule-of-a" })]);
    const draftB = await createDraft(ownerB, workspaceB.id);

    const readA = await draft(owner, "GET");
    const deletedA = await draft(owner, "DELETE");

    expect(deletedA.statusCode).toBe(200);
    expect(readA.body).not.toContain(draftB.id);
    const readB = await draft(ownerB, "GET", undefined, workspaceB.id);
    expect(dataOf<IDraftBody>(readB)).toEqual(draftB);
    expect(draftB).toMatchObject({ versionNo: 1, rules: [] });
  });

  describe("life of a draft", () => {
    it("create, read, change and discard, each with its own answer", async () => {
      const created = await createDraft();
      expect(created).toMatchObject({
        versionNo: 1,
        status: "draft",
        version: 1,
        basedOnVersionNo: null,
        validatedAt: null,
        rules: [],
      });
      expect(created.id).toMatch(/^pol_[0-9a-f-]{36}$/);

      const updated = await savedRules([
        aRuleInput({ ruleKey: "second", priority: 20 }),
        aRuleInput({ ruleKey: "first", priority: 10 }),
      ]);
      expect(updated.version).toBe(2);
      expect(updated.rules.map((rule) => rule.ruleKey)).toEqual(["first", "second"]);
      expect(dataOf<IDraftBody>(await draft(owner, "GET"))).toEqual(updated);

      const discarded = await draft(owner, "DELETE");
      expect(discarded.statusCode).toBe(200);
      expect(discarded.json()).toMatchObject({ message: "Policy draft discarded." });
      expect((await draft(owner, "GET")).statusCode).toBe(404);
      expect((await createDraft()).versionNo).toBe(2);
    });

    it("a second draft answers 409 VF_DRAFT_EXISTS", async () => {
      await createDraft();

      const response = await draft(owner, "POST", {});

      expect(response.statusCode).toBe(409);
      expect(response.json<IErrorBody>().error.code).toBe(ErrorCodes.DRAFT_EXISTS);
    });

    it("an old version number answers 409 VF_VERSION_CONFLICT and changes nothing", async () => {
      await createDraft();
      const current = await savedRules([aRuleInput()]);

      const response = await draft(owner, "PUT", { version: 1, rules: [] });

      expect(response.statusCode).toBe(409);
      expect(response.json<IErrorBody>().error.code).toBe(ErrorCodes.VERSION_CONFLICT);
      expect(dataOf<IDraftBody>(await draft(owner, "GET"))).toEqual(current);
    });

    it("without a draft, read, change and discard answer 404", async () => {
      for (const { method, payload } of DRAFT_ROUTES.filter((route) => route.method !== "POST")) {
        const response = await draft(owner, method, payload);
        expect(response.statusCode, method).toBe(404);
      }
    });

    it("a draft or a discarded version cannot be the base of a new draft", async () => {
      await createDraft();
      await draft(owner, "DELETE");

      for (const fromVersionNo of [1, 99]) {
        const response = await draft(owner, "POST", { fromVersionNo });
        expect(response.statusCode).toBe(404);
      }
      expect((await draft(owner, "GET")).statusCode).toBe(404);
    });

    it("writes one event for create and one for discard, none for a change, and no rule text", async () => {
      await createDraft();
      await savedRules([aRuleInput({ expression: `tool.name == "${SENTINEL}"` })]);
      await draft(owner, "DELETE");

      const rows = await admin.$queryRaw<{ eventType: string; payload: Uint8Array }[]>`
        SELECT event_type AS "eventType", payload FROM outbox_events
        WHERE event_type LIKE 'policy.%' ORDER BY seq`;
      expect(rows.map((row) => row.eventType)).toEqual([
        "policy.draft_created",
        "policy.draft_discarded",
      ]);
      for (const row of rows) {
        expect(decodeConfigChanged(new Uint8Array(row.payload)).policyVersionNo).toBe(1);
        expect(Buffer.from(row.payload).toString("latin1")).not.toContain(SENTINEL);
      }
    });

    it("never answers with the compiled bundle or its hash", async () => {
      const created = await createDraft();
      await storeBundle(admin, PolicyVersionId.create(created.id.replace("pol_", "")));

      const response = await draft(owner, "GET");

      expect(dataOf<IDraftBody>(response).validatedAt).not.toBeNull();
      expect(propertyNames(response.json()).filter((name) => /bundle|hash/i.test(name))).toEqual(
        [],
      );
    });
  });

  describe("what a change may hold", () => {
    beforeEach(async () => {
      await createDraft();
    });

    it("refuses 501 rules", async () => {
      const rules = Array.from({ length: 501 }, (_, index) => ({
        ruleKey: `r${String(index)}`,
        name: "n",
        priority: 1,
        expression: "true",
        action: "allow",
        isEnabled: true,
      }));

      const error = await refusal(rules.map((rule) => ({ ...rule })));

      expect(error.details).toEqual([{ field: "rules", rule: "arrayMaxSize" }]);
    });

    it("refuses a repeated key and names the second rule", async () => {
      const error = await refusal([aRuleInput(), aRuleInput()]);

      expect(error.details).toEqual([{ field: "rules.1.ruleKey", rule: ErrorRules.UNIQUE }]);
    });

    it.each([
      ["an unknown field", { compiledBundle: "AAAA" }, "rules.0.compiledBundle"],
      ["an unknown action", { action: "deny" }, "rules.0.action"],
      ["null for an optional field", { description: null }, "rules.0.description"],
      ["a number as text", { priority: "5" }, "rules.0.priority"],
      ["a template id without its prefix", { templateId: "abc" }, "rules.0.templateId"],
      ["a control character", { agentMessage: "a\u0000b" }, "rules.0.agentMessage"],
      ["a bidi override in the rule", { expression: "true\u202E" }, "rules.0.expression"],
      ["an approval route on a block", { approvalRoute: "finance" }, "rules.0.approvalRoute"],
      ["an approval without a route", { action: "require_approval" }, "rules.0.approvalRoute"],
    ])("refuses %s", async (_name, overrides, field) => {
      const error = await refusal([{ ...aRuleInput(), ...overrides }]);

      expect(new Set(error.details?.map((detail) => detail.field))).toEqual(new Set([field]));
    });

    it.each([[null], ["text"], [[]]])("refuses %j in place of a rule", async (rule) => {
      await refusal([rule]);
    });

    it("refuses a template that does not exist", async () => {
      const error = await refusal([
        { ...aRuleInput(), templateId: "tpl_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01" },
      ]);

      expect(error.details).toEqual([
        { field: "rules.0.templateId", rule: ErrorRules.NOT_ALLOWED },
      ]);
    });

    it("answers 413 for a body over the limit", async () => {
      const rules = Array.from({ length: 30 }, (_, index) =>
        aRuleInput({ ruleKey: `r${String(index)}-x`, expression: `"${"a".repeat(4000)}" != ""` }),
      );

      const response = await draft(owner, "PUT", { version: 1, rules });

      expect(response.statusCode).toBe(413);
      expect(response.json<IErrorBody>().error.code).toBe(ErrorCodes.PAYLOAD_TOO_LARGE);
    });

    it("neither the answer to a refused rule nor the logs repeat its text", async () => {
      const response = await draft(owner, "PUT", {
        version: 1,
        rules: [aRuleInput({ expression: `${SENTINEL}\u0000` })],
      });
      await savedRules([aRuleInput({ expression: `tool.name == "${SENTINEL}"` })]);

      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain(SENTINEL);
      expect(logs.lines().join("\n")).not.toContain(SENTINEL);
    });
  });

  describe("rule templates", () => {
    it("needs a signed-in person, but no workspace", async () => {
      const newcomer = await world.signUp();

      expect((await call(world, null, "GET", "/rule-templates")).statusCode).toBe(401);
      expect((await call(world, newcomer, "GET", "/rule-templates")).statusCode).toBe(200);
    });

    it("lists the eight templates and filters by category", async () => {
      const all = pageOf<ITemplateBody>(await call(world, owner, "GET", "/rule-templates"));
      const sql = pageOf<ITemplateBody>(
        await call(world, owner, "GET", "/rule-templates?category=sql"),
      );

      expect(all.meta.totalItems).toBe(8);
      expect(all.data.every((template) => /^tpl_[0-9a-f-]{36}$/.test(template.id))).toBe(true);
      expect(sql.data.length).toBeGreaterThan(0);
      expect(new Set(sql.data.map((template) => template.category))).toEqual(new Set(["sql"]));
    });

    it("refuses an unknown category", async () => {
      const response = await call(world, owner, "GET", "/rule-templates?category=nope");

      expect(response.statusCode).toBe(400);
    });

    it("a rule may name the template it came from", async () => {
      const [template] = pageOf<ITemplateBody>(
        await call(world, owner, "GET", "/rule-templates"),
      ).data;
      await createDraft();

      const saved = await savedRules([{ ...aRuleInput(), templateId: template?.id }]);

      expect(saved.rules[0]?.templateId).toBe(template?.id);
    });
  });
});
