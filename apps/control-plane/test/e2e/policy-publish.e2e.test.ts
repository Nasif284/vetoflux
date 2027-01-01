import { decodeConfigChanged } from "@vetoflux/events";
import { ErrorCodes } from "@vetoflux/errors";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aRuleInput } from "../builders/policy-draft.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { LoopbackPolicyEngine } from "../fakes/policies/services/loopback-policy-engine.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { requireUrl } from "../integration/upstreams/upstreams-seed.ts";
import { call, propertyNames } from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import {
  dataOf,
  pageOf,
  WorkspaceWorld,
  type IErrorBody,
  type InjectResponse,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

interface IVersionBody {
  id: string;
  versionNo: number;
  status: string;
  version: number;
  changeNote: string | null;
  validatedAt: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  rules?: { ruleKey: string }[];
}

const MISSING_WORKSPACE = "ws_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
const LOG_MESSAGE = "policy publish finished";
const NOTE = "note-marker-7f3a9c";
const EXPRESSION = 'tool.name == "expression-marker-7f3a9c"';
const PUBLISH = { version: 2, changeNote: NOTE };
const READS = ["active", "versions", "versions/1"];

describe("policy publish e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let engine: LoopbackPolicyEngine;
  let app: NestFastifyApplication;
  let world: WorkspaceWorld;
  let logs: CapturedLogDestination;
  let owner: ITestUser;
  let workspace: IWorkspaceBody;

  beforeAll(async () => {
    admin = createPrismaClient(adminUrl);
    engine = await LoopbackPolicyEngine.start();
  });

  afterAll(async () => {
    engine.stop();
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    const config = aConfig()
      .with({ DATABASE_URL: requireUrl(urls, "s4_app"), POLICY_ENGINE_ADDRESS: engine.address })
      .build();
    logs = new CapturedLogDestination();
    app = await aTestApp().withConfig(config).withLogDestination(logs).build();
    world = new WorkspaceWorld(app, admin, config);
    owner = await world.signUp();
    workspace = await world.createWorkspace(owner);
  });

  afterEach(async () => {
    await app.close();
  });

  function policies(
    user: ITestUser | null,
    method: "GET" | "POST" | "PUT",
    path: string,
    payload?: object,
    workspaceId = workspace.id,
  ): Promise<InjectResponse> {
    return call(world, user, method, `/workspaces/${workspaceId}/policies/${path}`, payload);
  }

  function publish(
    user: ITestUser | null = owner,
    payload: object = PUBLISH,
    workspaceId = workspace.id,
  ): Promise<InjectResponse> {
    return policies(user, "POST", "draft/publish", payload, workspaceId);
  }

  /** A draft with this one rule, not validated; the first one is at version 2. */
  async function aDraft(ruleKey = "first", user = owner, workspaceId = workspace.id) {
    const created = await policies(user, "POST", "draft", {}, workspaceId);
    expect(created.statusCode).toBe(201);
    const { version } = dataOf<IVersionBody>(created);
    const rules = [aRuleInput({ ruleKey, expression: EXPRESSION })];
    const saved = await policies(user, "PUT", "draft", { version, rules }, workspaceId);
    expect(saved.statusCode).toBe(200);
    return dataOf<IVersionBody>(saved);
  }

  async function aValidDraft(ruleKey = "first", user = owner, workspaceId = workspace.id) {
    const draft = await aDraft(ruleKey, user, workspaceId);
    const validated = await policies(user, "POST", "draft/validate", undefined, workspaceId);
    expect(validated.statusCode).toBe(200);
    return draft;
  }

  async function aPublished(ruleKey = "first", user = owner, workspaceId = workspace.id) {
    const { version } = await aValidDraft(ruleKey, user, workspaceId);
    const response = await publish(user, { ...PUBLISH, version }, workspaceId);
    expect(response.statusCode, response.body).toBe(200);
    return dataOf<IVersionBody>(response);
  }

  function errorOf(response: InjectResponse, statusCode: number, code: string): IErrorBody {
    expect(response.statusCode, response.body).toBe(statusCode);
    const body = response.json<IErrorBody>();
    expect(body.error.code).toBe(code);
    return body;
  }

  async function assertNothingPublished(): Promise<void> {
    expect((await policies(owner, "GET", "active")).statusCode).toBe(404);
    expect((await policies(owner, "GET", "draft")).statusCode).toBe(200);
    expect(await admin.configPublication.count({ where: { reason: "policy_published" } })).toBe(0);
    const events = await admin.$queryRaw<unknown[]>`
      SELECT 1 FROM outbox_events WHERE event_type = 'policy.published'`;
    expect(events).toEqual([]);
  }

  function publishLines(): Record<string, unknown>[] {
    return logs.entries().filter((line) => line["msg"] === LOG_MESSAGE);
  }

  describe("who may publish and read", () => {
    it("answers 401 without a token", async () => {
      expect((await publish(null)).statusCode).toBe(401);
      for (const path of READS) {
        expect((await policies(null, "GET", path)).statusCode, path).toBe(401);
      }
    });

    it("an admin may publish", async () => {
      const member = await world.joinAs(owner, workspace, "admin");
      await aValidDraft();

      const response = await publish(member);

      expect(response.statusCode).toBe(200);
      expect(dataOf<IVersionBody>(response).publishedBy).toBe(member.publicId);
    });

    it.each(["approver", "viewer"])("the role %s gets 403 on publish", async (role) => {
      const member = await world.joinAs(owner, workspace, role);
      await aValidDraft();

      errorOf(await publish(member), 403, ErrorCodes.FORBIDDEN);

      await assertNothingPublished();
    });

    it.each(["approver", "viewer"])("the role %s may read every version", async (role) => {
      const member = await world.joinAs(owner, workspace, role);
      await aPublished();

      for (const path of READS) {
        expect((await policies(member, "GET", path)).statusCode, path).toBe(200);
      }
    });

    it("a person outside the workspace gets the same 403 as for an unknown one", async () => {
      const stranger = await world.signUp();
      await world.createWorkspace(stranger);
      await aValidDraft();

      const foreign = errorOf(await publish(stranger), 403, ErrorCodes.FORBIDDEN);
      const missing = errorOf(
        await publish(stranger, PUBLISH, MISSING_WORKSPACE),
        403,
        ErrorCodes.FORBIDDEN,
      );
      expect(foreign.message).toBe(missing.message);
      for (const path of READS) {
        errorOf(await policies(stranger, "GET", path), 403, ErrorCodes.FORBIDDEN);
      }
      await assertNothingPublished();
    });

    it("workspace B never sees or publishes a policy of workspace A", async () => {
      const ownerB = await world.signUp();
      const workspaceB = await world.createWorkspace(ownerB);
      const published = await aPublished("rule-of-a");
      const draft = await aValidDraft("draft-of-a");
      const inB = (path: string) => policies(ownerB, "GET", path, undefined, workspaceB.id);

      errorOf(await publish(ownerB, PUBLISH, workspaceB.id), 404, ErrorCodes.NOT_FOUND);
      for (const path of ["draft", "active", "versions/1", "versions/2"]) {
        errorOf(await inB(path), 404, ErrorCodes.NOT_FOUND);
      }
      const list = await inB("versions");

      expect(pageOf<IVersionBody>(list)).toMatchObject({ data: [], meta: { totalItems: 0 } });
      expect(dataOf<IVersionBody>(await policies(owner, "GET", "active"))).toEqual(published);
      const kept = dataOf<IVersionBody>(await policies(owner, "GET", "draft"));
      expect(kept).toMatchObject({ id: draft.id, status: "draft" });
    });
  });

  describe("what cannot be published", () => {
    it("answers 404 without a draft", async () => {
      errorOf(await publish(), 404, ErrorCodes.NOT_FOUND);
    });

    it("refuses a draft that was never validated", async () => {
      await aDraft();

      errorOf(await publish(), 422, ErrorCodes.DRAFT_NOT_VALIDATED);

      await assertNothingPublished();
    });

    it("refuses a draft that was edited after validation", async () => {
      await aValidDraft();
      await policies(owner, "PUT", "draft", { version: 2, rules: [aRuleInput()] });

      errorOf(
        await publish(owner, { ...PUBLISH, version: 3 }),
        422,
        ErrorCodes.DRAFT_NOT_VALIDATED,
      );

      await assertNothingPublished();
    });

    it("refuses another draft version than the current one", async () => {
      await aValidDraft();

      errorOf(await publish(owner, { ...PUBLISH, version: 1 }), 409, ErrorCodes.VERSION_CONFLICT);

      await assertNothingPublished();
    });

    it.each([
      ["a missing change note", { version: 2 }, "changeNote"],
      ["an empty change note", { version: 2, changeNote: "" }, "changeNote"],
      ["a blank change note", { version: 2, changeNote: "  " }, "changeNote"],
      ["a change note over 1000", { version: 2, changeNote: "a".repeat(1001) }, "changeNote"],
      ["a control character", { version: 2, changeNote: "a\u0000b" }, "changeNote"],
      ["a missing version", { changeNote: NOTE }, "version"],
      ["a version as text", { version: "2", changeNote: NOTE }, "version"],
      ["an unknown field", { ...PUBLISH, compiledBundle: "AAAA" }, "compiledBundle"],
    ])("refuses %s", async (_name, payload, field) => {
      await aValidDraft();

      const body = errorOf(await publish(owner, payload), 400, ErrorCodes.VALIDATION_FAILED);

      expect(new Set(body.error.details?.map((detail) => detail.field))).toEqual(new Set([field]));
      await assertNothingPublished();
    });
  });

  describe("a published policy", () => {
    it("is the active one, has its number, and leaves no draft", async () => {
      const draft = await aValidDraft();

      const response = await publish();

      expect(response.json()).toMatchObject({ statusCode: 200, message: "Policy published." });
      const published = dataOf<IVersionBody>(response);
      expect(published).toMatchObject({
        id: draft.id,
        versionNo: 1,
        status: "published",
        version: 2,
        changeNote: NOTE,
        publishedBy: owner.publicId,
        publishedAt: expect.any(String) as string,
        rules: [{ ruleKey: "first" }],
      });
      expect(dataOf<IVersionBody>(await policies(owner, "GET", "active"))).toEqual(published);
      expect(dataOf<IVersionBody>(await policies(owner, "GET", "versions/1"))).toEqual(published);
      expect((await policies(owner, "GET", "draft")).statusCode).toBe(404);
      errorOf(await publish(), 404, ErrorCodes.NOT_FOUND);
    });

    it("replaces the one before it, which stays readable as superseded", async () => {
      await aPublished("first");
      const second = await aPublished("second");

      expect(dataOf<IVersionBody>(await policies(owner, "GET", "active"))).toEqual(second);
      const old = dataOf<IVersionBody>(await policies(owner, "GET", "versions/1"));
      expect(old).toMatchObject({ status: "superseded", rules: [{ ruleKey: "first" }] });
    });

    it("writes policy.published with number, person and config version, and no rule text", async () => {
      await aPublished();

      const rows = await admin.$queryRaw<{ payload: Uint8Array }[]>`
        SELECT payload FROM outbox_events WHERE event_type = 'policy.published'`;
      const publications = await admin.configPublication.findMany({
        where: { reason: "policy_published" },
      });
      expect(rows).toHaveLength(1);
      expect(publications).toHaveLength(1);
      const payload = Buffer.from(rows[0]?.payload ?? []);
      expect(decodeConfigChanged(new Uint8Array(payload))).toMatchObject({
        policyVersionNo: 1,
        configVersion: publications[0]?.configVersion,
        actorUserId: owner.publicId
          .replace("usr_", "")
          .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5"),
      });
      expect(payload.toString("latin1")).not.toContain("marker-7f3a9c");
    });

    it("logs one line per publish, with counts and no note or rule text", async () => {
      await aDraft();
      await publish();
      await policies(owner, "POST", "draft/validate");
      const response = await publish();

      expect(publishLines()).toMatchObject([
        { result: ErrorCodes.DRAFT_NOT_VALIDATED, version_no: 1, rule_count: null },
        {
          result: "ok",
          version_no: 1,
          rule_count: 1,
          request_id: response.headers["x-request-id"],
        },
      ]);
      expect(logs.lines().join("\n")).not.toContain("marker-7f3a9c");
    });

    it("no answer holds the compiled bundle or its hash", async () => {
      await aPublished();

      for (const path of READS) {
        const names = propertyNames((await policies(owner, "GET", path)).json());
        expect(names.filter((name) => /bundle|hash/i.test(name))).toEqual([]);
      }
    });
  });

  describe("reading versions", () => {
    it("answers 404 while nothing is published, also with a draft", async () => {
      await aValidDraft();

      errorOf(await policies(owner, "GET", "active"), 404, ErrorCodes.NOT_FOUND);
    });

    it("lists the newest first, by page and without rules", async () => {
      await aPublished("first");
      await aPublished("second");
      await aDraft("third");

      const first = pageOf<IVersionBody>(await policies(owner, "GET", "versions?limit=2"));
      const last = pageOf<IVersionBody>(await policies(owner, "GET", "versions?limit=2&page=2"));

      expect(first.data.map(({ versionNo, status }) => [versionNo, status])).toEqual([
        [3, "draft"],
        [2, "published"],
      ]);
      expect(last.data.map(({ versionNo, status }) => [versionNo, status])).toEqual([
        [1, "superseded"],
      ]);
      expect(first.meta).toEqual({ page: 1, limit: 2, totalItems: 3, totalPages: 2 });
      expect(propertyNames(first).filter((name) => /rules|expression/.test(name))).toEqual([]);
    });

    it("refuses a page size over the limit", async () => {
      errorOf(
        await policies(owner, "GET", "versions?limit=101"),
        400,
        ErrorCodes.VALIDATION_FAILED,
      );
    });

    it.each(["2", "0", "-1", "1.0", "01", "1e0", "abc", "2147483648", "99999999999999999999"])(
      "answers the same 404 for the version number %s",
      async (versionNo) => {
        await aPublished();

        const response = await policies(owner, "GET", `versions/${versionNo}`);

        const body = errorOf(response, 404, ErrorCodes.NOT_FOUND);
        expect(body.message).toBe("Policy version not found.");
      },
    );
  });
});
