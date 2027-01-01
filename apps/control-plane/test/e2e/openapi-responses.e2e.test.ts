import { readFileSync } from "node:fs";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { OpenAPIObject } from "@nestjs/swagger";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { aRuleInput } from "../builders/policy-draft.builder.ts";
import { LoopbackPolicyEngine } from "../fakes/policies/services/loopback-policy-engine.ts";
import { call } from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import { responseSchema, schemaProblems } from "./fixtures/openapi-schema-check.ts";
import {
  dataOf,
  pageOf,
  PASSWORD,
  WorkspaceWorld,
  type InjectResponse,
  type IMemberBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

type Method = "get" | "post" | "patch" | "delete";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function committedDocument(): OpenAPIObject {
  const parsed: unknown = JSON.parse(
    readFileSync(new URL("../../openapi.json", import.meta.url), "utf8"),
  );
  if (typeof parsed !== "object" || parsed === null || !("paths" in parsed)) {
    throw new Error("openapi.json is not an OpenAPI document");
  }
  return parsed as OpenAPIObject;
}

describe("real responses match the committed OpenAPI document", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  const document = committedDocument();
  const apps: NestFastifyApplication[] = [];
  let admin: PrismaClient;
  let app: NestFastifyApplication;
  let world: WorkspaceWorld;

  function expectDocumented(method: Method, path: string, response: InjectResponse): void {
    const schema = responseSchema(document, method, path, response.statusCode);

    expect(schema, `${method} ${path} ${String(response.statusCode)} has a schema`).toBeDefined();
    expect(schemaProblems(document, schema ?? {}, response.json())).toEqual([]);
  }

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
    app = await aTestApp().withConfig(config).build();
    apps.push(app);
    world = new WorkspaceWorld(app, admin, config);
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((running) => running.close()));
  });

  it("would catch an undocumented field, a missing field and a wrong type", () => {
    const schema = responseSchema(document, "get", "/api/v1/me", 200) ?? {};
    const user = {
      id: `usr_${"a".repeat(32)}`,
      email: "a@example.com",
      displayName: "A",
      version: 1,
    };
    const envelope = (data: object): object => ({ statusCode: 200, message: "OK.", data });

    expect(schemaProblems(document, schema, envelope({ user, workspaces: [] }))).toEqual([]);
    expect(
      schemaProblems(document, schema, envelope({ user, workspaces: [], token: "x" })),
    ).toEqual(["body.data.token: is not documented"]);
    expect(
      schemaProblems(document, schema, envelope({ user: { ...user, id: 7 }, workspaces: [] })),
    ).toEqual(["body.data.user.id: is integer, expected string"]);
    expect(schemaProblems(document, schema, envelope({ user }))).toEqual([
      "body.data.workspaces: is missing",
    ]);
    expect(schemaProblems(document, schema, { user, workspaces: [] })).toEqual([
      "body.statusCode: is missing",
      "body.message: is missing",
      "body.data: is missing",
      "body.user: is not documented",
      "body.workspaces: is not documented",
    ]);
  });

  it("matches for sign-in and refresh", async () => {
    const user = await world.signUp();
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: user.email, password: PASSWORD },
    });
    const cookie = login.cookies.find((entry) => entry.name === "__Secure-vf_rt");
    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      headers: { origin: config.DASHBOARD_ORIGIN },
      cookies: { "__Secure-vf_rt": cookie?.value ?? "" },
    });

    expect([login.statusCode, refresh.statusCode]).toEqual([200, 200]);
    expectDocumented("post", "/api/v1/auth/login", login);
    expectDocumented("post", "/api/v1/auth/refresh", refresh);
  });

  it("matches for /me and the workspace reads", async () => {
    const owner = await world.signUp();
    const created = await world.request(owner, "POST", "/workspaces", {
      payload: { slug: "acme-docs", name: "Acme", timeZone: "Asia/Kolkata" },
    });
    const id = dataOf<{ id: string }>(created).id;

    expect(created.statusCode).toBe(201);
    expectDocumented("post", "/api/v1/workspaces", created);
    expectDocumented("get", "/api/v1/me", await world.request(owner, "GET", "/me"));
    expectDocumented("get", "/api/v1/workspaces", await world.request(owner, "GET", "/workspaces"));
    expectDocumented(
      "get",
      "/api/v1/workspaces/{ws}",
      await world.request(owner, "GET", `/workspaces/${id}`),
    );
  });

  it("matches for invites, accepting one and member changes", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const teammate = await world.signUp();
    const invite = await world.request(owner, "POST", `/workspaces/${workspace.id}/invites`, {
      payload: { email: teammate.email, role: "viewer" },
    });
    const invites = await world.request(owner, "GET", `/workspaces/${workspace.id}/invites`);
    const accepted = await world.acceptInvite(teammate, await world.inviteTokenFor(teammate.email));
    const members = await world.request(owner, "GET", `/workspaces/${workspace.id}/members`);
    const member = pageOf<IMemberBody>(members).data.find(
      (item) => item.userId === teammate.publicId,
    );
    const changed = await world.request(
      owner,
      "PATCH",
      `/workspaces/${workspace.id}/members/${member?.id ?? ""}`,
      { payload: { role: "approver", version: member?.version ?? 0 } },
    );

    expect([invite, invites, accepted, members, changed].map((r) => r.statusCode)).toEqual([
      201, 200, 200, 200, 200,
    ]);
    expectDocumented("post", "/api/v1/workspaces/{ws}/invites", invite);
    expectDocumented("get", "/api/v1/workspaces/{ws}/invites", invites);
    expectDocumented("post", "/api/v1/invites/accept", accepted);
    expectDocumented("get", "/api/v1/workspaces/{ws}/members", members);
    expectDocumented("patch", "/api/v1/workspaces/{ws}/members/{memberId}", changed);
  });

  it("matches for error answers, including field details", async () => {
    const owner = await world.signUp();
    const noToken = await world.request(null, "GET", "/me");
    const invalid = await world.request(owner, "POST", "/workspaces", {
      payload: { slug: "x", name: "" },
    });

    expect([noToken.statusCode, invalid.statusCode]).toEqual([401, 400]);
    expectDocumented("get", "/api/v1/me", noToken);
    expectDocumented("post", "/api/v1/workspaces", invalid);
  });

  it("matches for a draft validation, also with a refused rule, and for a published policy", async () => {
    const engine = await LoopbackPolicyEngine.start();
    try {
      const withEngine = aConfig()
        .with({
          DATABASE_URL: requireUrl(urls, "s4_app"),
          POLICY_ENGINE_ADDRESS: engine.address,
        })
        .build();
      const ownApp = await aTestApp().withConfig(withEngine).build();
      apps.push(ownApp);
      const ownWorld = new WorkspaceWorld(ownApp, admin, withEngine);
      const owner = await ownWorld.signUp();
      const workspace = await ownWorld.createWorkspace(owner);
      const draft = `/workspaces/${workspace.id}/policies/draft`;
      await call(ownWorld, owner, "POST", draft, {});
      await call(ownWorld, owner, "PUT", draft, {
        version: 1,
        rules: [aRuleInput({ action: "log_only" })],
      });

      const valid = await call(ownWorld, owner, "POST", `${draft}/validate`);
      const publish = { version: 2, changeNote: "First policy" };
      const published = await call(ownWorld, owner, "POST", `${draft}/publish`, publish);
      const policies = `/workspaces/${workspace.id}/policies`;
      const active = await call(ownWorld, owner, "GET", `${policies}/active`);
      const versions = await call(ownWorld, owner, "GET", `${policies}/versions`);
      const version = await call(ownWorld, owner, "GET", `${policies}/versions/1`);
      await call(ownWorld, owner, "POST", draft, {});
      engine.script = () => ({
        response: {
          valid: false,
          errors: [{ ruleKey: "block-drop", code: 1, line: 1, column: 2, message: "no" }],
          warnings: [],
          compiledBundle: Buffer.alloc(0),
          bundleHash: Buffer.alloc(0),
        },
      });
      const refused = await call(ownWorld, owner, "POST", `${draft}/validate`);

      expect([valid.statusCode, refused.statusCode]).toEqual([200, 422]);
      const path = "/api/v1/workspaces/{ws}/policies/draft/validate";
      expectDocumented("post", path, valid);
      expectDocumented("post", path, refused);
      const read = [published, active, versions, version];
      expect(read.map((response) => response.statusCode)).toEqual([200, 200, 200, 200]);
      const documented = "/api/v1/workspaces/{ws}/policies";
      expectDocumented("post", `${documented}/draft/publish`, published);
      expectDocumented("get", `${documented}/active`, active);
      expectDocumented("get", `${documented}/versions`, versions);
      expectDocumented("get", `${documented}/versions/{versionNo}`, version);
    } finally {
      engine.stop();
    }
  });

  it("matches for the health probes", async () => {
    const live = await app.inject({ method: "GET", url: "/healthz" });
    const ready = await app.inject({ method: "GET", url: "/readyz" });

    expect([live.statusCode, ready.statusCode]).toEqual([200, 200]);
    expectDocumented("get", "/healthz", live);
    expectDocumented("get", "/readyz", ready);
  });
});
