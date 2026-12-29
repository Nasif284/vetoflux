import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { ErrorRules } from "@vetoflux/errors";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { seedAdminTool } from "../integration/upstreams/tools-seed.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import {
  addUpstream,
  bearerUpstreamInput,
  call,
  createAgent,
  createKey,
  propertyNames,
  routeTable,
  setGrant,
  type IAgentBody,
  type IAgentDetailBody,
  type ICreatedKeyBody,
  type IGrantBody,
  type IKeyBody,
  type IUpstreamDetailBody,
} from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import {
  dataOf,
  pageOf,
  WorkspaceWorld,
  type IErrorBody,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

const CONFIG_TOPIC = "vf.config-changes.v1";

describe("agents e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  const apps: NestFastifyApplication[] = [];
  let admin: PrismaClient;
  let world: WorkspaceWorld;
  let logs: CapturedLogDestination;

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
    const app = await aTestApp().withConfig(config).withLogDestination(logs).build();
    apps.push(app);
    world = new WorkspaceWorld(app, admin, config);
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  async function ownerWithWorkspace(): Promise<{ owner: ITestUser; workspace: IWorkspaceBody }> {
    const owner = await world.signUp();
    return { owner, workspace: await world.createWorkspace(owner) };
  }

  async function fullScene(owner: ITestUser, workspace: IWorkspaceBody) {
    const agent = await createAgent(world, owner, workspace);
    const key = await createKey(world, owner, workspace, agent);
    const upstream = await addUpstream(world, owner, workspace);
    await setGrant(world, owner, workspace, agent, upstream);
    return { agent, key, upstream };
  }

  async function agentDetail(
    user: ITestUser,
    workspace: IWorkspaceBody,
    agent: IAgentBody,
  ): Promise<IAgentDetailBody> {
    const response = await call(
      world,
      user,
      "GET",
      `/workspaces/${workspace.id}/agents/${agent.id}`,
    );
    expect(response.statusCode).toBe(200);
    return dataOf<IAgentDetailBody>(response);
  }

  async function keysOf(
    user: ITestUser,
    workspace: IWorkspaceBody,
    agent: IAgentBody,
  ): Promise<IKeyBody[]> {
    const response = await call(
      world,
      user,
      "GET",
      `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
    );
    expect(response.statusCode).toBe(200);
    return pageOf<IKeyBody>(response).data;
  }

  describe("without an access token", () => {
    const ids = {
      workspaceId: "ws_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01",
      agentId: "agt_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a02",
      keyId: "key_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a03",
      upstreamId: "up_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a04",
    };

    it.each(routeTable(ids).map((route) => [route.name, route] as const))(
      "%s answers 401",
      async (_name, route) => {
        const response = await call(world, null, route.method, route.url, route.payload);

        expect(response.statusCode).toBe(401);
      },
    );
  });

  describe("roles", () => {
    it.each(["approver", "viewer"] as const)(
      "every write route answers 403 to an %s, reads answer 200, and nothing changes",
      async (role) => {
        const { owner, workspace } = await ownerWithWorkspace();
        const { agent, key, upstream } = await fullScene(owner, workspace);
        const member = await world.joinAs(owner, workspace, role);
        const routes = routeTable({
          workspaceId: workspace.id,
          agentId: agent.id,
          keyId: key.id,
          upstreamId: upstream.id,
        });

        for (const route of routes) {
          const response = await call(world, member, route.method, route.url, route.payload);

          const expected = route.method === "GET" ? 200 : 403;
          expect(response.statusCode, route.name).toBe(expected);
          if (expected === 403) {
            expect(response.json<IErrorBody>().error.code, route.name).toBe("VF_FORBIDDEN");
          }
        }

        const after = await agentDetail(owner, workspace, agent);
        expect(after).toMatchObject({
          version: 1,
          status: "active",
          archivedAt: null,
          description: "",
        });
        expect(after.grants.map((grant) => grant.upstreamId)).toEqual([upstream.id]);
        expect(await keysOf(owner, workspace, agent)).toEqual([
          expect.objectContaining({ id: key.id, state: "active", revokedAt: null }),
        ]);
        const agents = await call(world, owner, "GET", `/workspaces/${workspace.id}/agents`);
        expect(pageOf<IAgentBody>(agents).meta.totalItems).toBe(1);
        const upstreams = await call(world, owner, "GET", `/workspaces/${workspace.id}/upstreams`);
        expect(pageOf<{ id: string }>(upstreams).meta.totalItems).toBe(1);
        const detail = await call(
          world,
          owner,
          "GET",
          `/workspaces/${workspace.id}/upstreams/${upstream.id}`,
        );
        expect(dataOf<IUpstreamDetailBody>(detail)).toMatchObject({
          version: 1,
          status: "active",
          credentialVersion: 1,
        });
      },
    );
  });

  describe("an id from another workspace", () => {
    it("every route answers 404 for an id from another workspace (16-route matrix)", async () => {
      const ownerA = await world.signUp();
      const workspaceA = await world.createWorkspace(ownerA);
      const ownerB = await world.signUp();
      const workspaceB = await world.createWorkspace(ownerB);
      const sceneA = await fullScene(ownerA, workspaceA);
      const sceneB = await fullScene(ownerB, workspaceB);
      const foreign = {
        workspaceId: workspaceA.id,
        agentId: sceneB.agent.id,
        keyId: sceneB.key.id,
        upstreamId: sceneB.upstream.id,
      };
      const mixed = [
        { ...foreign, agentId: sceneA.agent.id },
        { ...foreign, upstreamId: sceneA.upstream.id },
      ];

      const routes = [...routeTable(foreign), ...mixed.flatMap((ids) => routeTable(ids))];
      const idRoutes = routes.filter(
        (route) =>
          route.usesId !== "none" &&
          (route.url.includes(sceneB.agent.id) ||
            route.url.includes(sceneB.key.id) ||
            route.url.includes(sceneB.upstream.id)),
      );
      for (const route of idRoutes) {
        const response = await call(world, ownerA, route.method, route.url, route.payload);

        expect(response.statusCode, `${route.name} ${route.url}`).toBe(404);
        expect(response.json<IErrorBody>().error.code).toBe("VF_NOT_FOUND");
        for (const hidden of [sceneB.agent.id, sceneB.agent.name, sceneB.upstream.name]) {
          expect(response.body).not.toContain(hidden);
        }
      }
      expect(idRoutes.length).toBeGreaterThanOrEqual(12);

      const lists = await Promise.all([
        call(world, ownerA, "GET", `/workspaces/${workspaceA.id}/agents`),
        call(world, ownerA, "GET", `/workspaces/${workspaceA.id}/upstreams`),
      ]);
      for (const list of lists) {
        expect(list.statusCode).toBe(200);
        for (const hidden of [sceneB.agent.id, sceneB.agent.name, sceneB.upstream.id]) {
          expect(list.body).not.toContain(hidden);
        }
      }
      const sameName = await call(world, ownerA, "POST", `/workspaces/${workspaceA.id}/agents`, {
        name: sceneB.agent.name,
        environment: "development",
      });
      expect(sameName.statusCode).toBe(201);

      const agentB = await agentDetail(ownerB, workspaceB, sceneB.agent);
      expect(agentB).toMatchObject({ version: 1, status: "active", archivedAt: null });
      expect(agentB.grants.map((grant) => grant.upstreamId)).toEqual([sceneB.upstream.id]);
      expect(await keysOf(ownerB, workspaceB, sceneB.agent)).toEqual([
        expect.objectContaining({ id: sceneB.key.id, state: "active", revokedAt: null }),
      ]);
      const upstreamB = await call(
        world,
        ownerB,
        "GET",
        `/workspaces/${workspaceB.id}/upstreams/${sceneB.upstream.id}`,
      );
      expect(dataOf<IUpstreamDetailBody>(upstreamB)).toMatchObject({
        version: 1,
        status: "active",
        credentialVersion: 1,
      });
    });
  });

  describe("agent keys", () => {
    it("create key answers 201 with secret once; list and get never include a secret or a hash", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);

      const live = await createKey(world, owner, workspace, agent);
      const test = await createKey(world, owner, workspace, agent, { mode: "test" });

      expect(live.secret.startsWith("vf_live_")).toBe(true);
      expect(test.secret.startsWith("vf_test_")).toBe(true);
      expect(live.keyPrefix).toBe(live.secret.slice(0, 12));
      expect(test.keyPrefix).toBe(test.secret.slice(0, 12));
      expect(live).toMatchObject({ agentId: agent.id, mode: "live", state: "active" });
      const listed = await call(
        world,
        owner,
        "GET",
        `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
      );
      const detail = await call(
        world,
        owner,
        "GET",
        `/workspaces/${workspace.id}/agents/${agent.id}`,
      );
      for (const response of [listed, detail]) {
        expect(response.statusCode).toBe(200);
        for (const issued of [live, test]) {
          expect(response.body).not.toContain(issued.secret);
        }
        const names = propertyNames(response.json());
        expect(names).not.toContain("secret");
        expect(names).not.toContain("keyHash");
        expect(names).not.toContain("key_hash");
      }
      expect(
        pageOf<IKeyBody>(listed)
          .data.map((key) => key.keyPrefix)
          .sort(),
      ).toEqual([live.keyPrefix, test.keyPrefix].sort());
    });

    it("the create key response has Cache-Control: no-store", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);

      const response = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
        {},
      );

      expect(response.statusCode).toBe(201);
      expect(response.headers["cache-control"]).toContain("no-store");
    });

    it("a third key answers 409 VF_KEY_LIMIT, and revoking one allows a new one", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);
      const first = await createKey(world, owner, workspace, agent);
      await createKey(world, owner, workspace, agent);

      const third = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
        {},
      );

      expect(third.statusCode).toBe(409);
      expect(third.json<IErrorBody>().error.code).toBe("VF_KEY_LIMIT");
      expect(await keysOf(owner, workspace, agent)).toHaveLength(2);
      const revoked = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/keys/${first.id}/revoke`,
        {
          reason: "rotated",
        },
      );
      expect(revoked.statusCode).toBe(200);
      expect(dataOf<IKeyBody>(revoked)).toMatchObject({
        state: "revoked",
        revokeReason: "rotated",
      });
      const again = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
        {},
      );
      expect(again.statusCode).toBe(201);
    });

    it("revoking a revoked key answers 409 VF_CONFLICT", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);
      const key = await createKey(world, owner, workspace, agent);
      await call(world, owner, "POST", `/workspaces/${workspace.id}/keys/${key.id}/revoke`, {});

      const second = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/keys/${key.id}/revoke`,
        {},
      );

      expect(second.statusCode).toBe(409);
      expect(second.json<IErrorBody>().error.code).toBe("VF_CONFLICT");
    });
  });

  describe("unknown body fields", () => {
    it("workspaceId on create agent and keyHash on create key answer 400 and write nothing", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);

      const withWorkspaceId = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/agents`,
        {
          name: "other-agent",
          environment: "development",
          workspaceId: randomUUID(),
        },
      );
      const withKeyHash = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
        { keyHash: "00".repeat(32) },
      );

      for (const response of [withWorkspaceId, withKeyHash]) {
        expect(response.statusCode).toBe(400);
        expect(response.json<IErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      }
      const agents = await call(world, owner, "GET", `/workspaces/${workspace.id}/agents`);
      expect(pageOf<IAgentBody>(agents).data.map((listed) => listed.id)).toEqual([agent.id]);
      expect(await keysOf(owner, workspace, agent)).toEqual([]);
    });
  });

  describe("versions", () => {
    it("PATCH with a stale version answers 409 VF_VERSION_CONFLICT and changes nothing", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);
      const url = `/workspaces/${workspace.id}/agents/${agent.id}`;
      const first = await call(world, owner, "PATCH", url, { version: 1, description: "first" });
      expect(first.statusCode).toBe(200);
      expect(dataOf<IAgentBody>(first).version).toBe(2);

      const stale = await call(world, owner, "PATCH", url, { version: 1, description: "stale" });

      expect(stale.statusCode).toBe(409);
      expect(stale.json<IErrorBody>().error.code).toBe("VF_VERSION_CONFLICT");
      expect(await agentDetail(owner, workspace, agent)).toMatchObject({
        version: 2,
        description: "first",
      });
    });
  });

  describe("agents", () => {
    it("creates, lists, gets, updates and archives an agent, and archiving revokes its keys", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const base = `/workspaces/${workspace.id}/agents`;
      const agent = await createAgent(world, owner, workspace, {
        description: "support bot",
        maxIdenticalCalls: 4,
      });
      expect(agent).toMatchObject({
        status: "active",
        environment: "development",
        description: "support bot",
        maxIdenticalCalls: 4,
        version: 1,
        archivedAt: null,
      });
      expect(agent.id.startsWith("agt_")).toBe(true);
      const listed = await call(world, owner, "GET", base);
      expect(pageOf<IAgentBody>(listed).data.map((item) => item.id)).toEqual([agent.id]);
      expect((await agentDetail(owner, workspace, agent)).grants).toEqual([]);

      const paused = await call(world, owner, "PATCH", `${base}/${agent.id}`, {
        version: 1,
        status: "paused",
        maxCallsPerMinute: 50,
      });
      expect(dataOf<IAgentBody>(paused)).toMatchObject({
        status: "paused",
        maxCallsPerMinute: 50,
        version: 2,
      });
      const pausedList = await call(world, owner, "GET", `${base}?status=paused`);
      expect(pageOf<IAgentBody>(pausedList).data).toHaveLength(1);
      const activeList = await call(world, owner, "GET", `${base}?status=active`);
      expect(pageOf<IAgentBody>(activeList).data).toHaveLength(0);

      const keyOne = await createKey(world, owner, workspace, agent);
      const keyTwo = await createKey(world, owner, workspace, agent);
      const archived = await call(world, owner, "DELETE", `${base}/${agent.id}`);
      expect(archived.statusCode).toBe(200);
      expect(dataOf<IAgentBody>(archived).archivedAt).not.toBeNull();
      const keys = await keysOf(owner, workspace, agent);
      expect(keys.map((key) => key.id).sort()).toEqual([keyOne.id, keyTwo.id].sort());
      for (const key of keys) {
        expect(key.state).toBe("revoked");
        expect(key.revokedAt).not.toBeNull();
      }
      const defaultList = await call(world, owner, "GET", base);
      expect(pageOf<IAgentBody>(defaultList).data).toEqual([]);
      const archivedList = await call(world, owner, "GET", `${base}?status=archived`);
      expect(pageOf<IAgentBody>(archivedList).data.map((item) => item.id)).toEqual([agent.id]);
      const again = await call(world, owner, "DELETE", `${base}/${agent.id}`);
      expect(again.statusCode).toBe(409);
      expect(again.json<IErrorBody>().error.code).toBe("VF_CONFLICT");
    });

    it("a taken name answers 409 VF_CONFLICT and an invalid status filter answers 400", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);

      const taken = await call(world, owner, "POST", `/workspaces/${workspace.id}/agents`, {
        name: agent.name,
        environment: "staging",
      });
      const badFilter = await call(
        world,
        owner,
        "GET",
        `/workspaces/${workspace.id}/agents?status=gone`,
      );

      expect(taken.statusCode).toBe(409);
      expect(taken.json<IErrorBody>().error.code).toBe("VF_CONFLICT");
      expect(badFilter.statusCode).toBe(400);
      expect(badFilter.json<IErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
    });
  });

  describe("grants", () => {
    // Stored directly, because this suite has no MCP server to sync from.
    function seedSearchTool(workspace: IWorkspaceBody, upstream: { id: string }): Promise<void> {
      return seedAdminTool(admin, {
        id: randomUUID(),
        workspaceId: workspace.id.replace("ws_", ""),
        upstreamId: upstream.id.replace("up_", ""),
        fingerprintId: randomUUID(),
        name: "search",
      });
    }

    it("sets, updates and removes a grant, and removing a missing grant answers 404", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);
      const upstream = await addUpstream(world, owner, workspace);
      const url = `/workspaces/${workspace.id}/agents/${agent.id}/grants/${upstream.id}`;
      await seedSearchTool(workspace, upstream);

      const listed = await call(world, owner, "PUT", url, {
        toolScope: "listed",
        allowedToolNames: ["search"],
      });
      expect(listed.statusCode).toBe(200);
      expect(dataOf<IGrantBody>(listed)).toMatchObject({
        upstreamId: upstream.id,
        upstreamName: upstream.name,
        toolScope: "listed",
        allowedToolNames: ["search"],
      });
      expect((await agentDetail(owner, workspace, agent)).grants).toEqual([
        expect.objectContaining({ upstreamId: upstream.id, toolScope: "listed" }),
      ]);

      const all = await call(world, owner, "PUT", url, { toolScope: "all" });
      expect(dataOf<IGrantBody>(all)).toMatchObject({ toolScope: "all", allowedToolNames: [] });
      const removed = await call(world, owner, "DELETE", url);
      expect(removed.statusCode).toBe(200);
      expect((await agentDetail(owner, workspace, agent)).grants).toEqual([]);
      const missing = await call(world, owner, "DELETE", url);
      expect(missing.statusCode).toBe(404);
      expect(missing.json<IErrorBody>().error.code).toBe("VF_NOT_FOUND");
    });

    it("a listed grant naming an unknown tool answers 400 unknown_tool and does not echo it", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const agent = await createAgent(world, owner, workspace);
      const upstream = await addUpstream(world, owner, workspace);
      const url = `/workspaces/${workspace.id}/agents/${agent.id}/grants/${upstream.id}`;
      await seedSearchTool(workspace, upstream);
      // The known name is accepted first, so the refusal below is about the unknown one.
      const known = await call(world, owner, "PUT", url, {
        toolScope: "listed",
        allowedToolNames: ["search"],
      });
      expect(known.statusCode).toBe(200);

      const unknown = await call(world, owner, "PUT", url, {
        toolScope: "listed",
        allowedToolNames: ["search", "no_such_tool_7f3k"],
      });

      expect(unknown.statusCode).toBe(400);
      expect(unknown.json()).toMatchObject({
        error: {
          code: "VF_VALIDATION_FAILED",
          details: [{ field: "allowedToolNames", rule: ErrorRules.UNKNOWN_TOOL }],
        },
      });
      expect(unknown.body).not.toContain("no_such_tool_7f3k");
      const [grant] = (await agentDetail(owner, workspace, agent)).grants;
      expect(grant).toMatchObject({ toolScope: "listed", allowedToolNames: ["search"] });
    });
  });

  describe("what leaves the service", () => {
    it("log scan: no submitted key, secret, password or hint appears in any log line of the suite", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const ws = `/workspaces/${workspace.id}`;
      const agent = await createAgent(world, owner, workspace);
      const liveKey = await createKey(world, owner, workspace, agent);
      const testKey = await createKey(world, owner, workspace, agent, { mode: "test" });
      const bearerSecret = `token-${randomUUID()}-Zq9X`;
      const basicPassword = `pw-${randomUUID()}-Hk3W`;
      const rotatedSecret = `token-${randomUUID()}-Mw4V`;
      const newPassword = `pw-${randomUUID()}-Rt6B`;
      const rejectedSecret = `bad-${randomUUID()}-Yp2K`;
      const bearer = await addUpstream(
        world,
        owner,
        workspace,
        bearerUpstreamInput({ credential: { secret: bearerSecret } }),
      );
      const basic = await addUpstream(
        world,
        owner,
        workspace,
        bearerUpstreamInput({
          authType: "basic",
          credential: { username: "svc-user", password: basicPassword },
        }),
      );

      const rotated = await call(world, owner, "POST", `${ws}/upstreams/${bearer.id}/credentials`, {
        authType: "bearer",
        credential: { secret: rotatedSecret },
      });
      expect(rotated.statusCode).toBe(201);
      const patched = await call(world, owner, "PATCH", `${ws}/upstreams/${basic.id}`, {
        version: basic.version,
        credential: { username: "svc-user", password: newPassword },
      });
      expect(patched.statusCode).toBe(200);
      const rejected = await call(world, owner, "POST", `${ws}/upstreams`, {
        ...bearerUpstreamInput(),
        credential: { secret: `${rejectedSecret}\nX-Injected: 1` },
      });
      expect(rejected.statusCode).toBe(400);

      const lines = logs.lines();
      expect(lines.length).toBeGreaterThan(0);
      const scanned = [
        liveKey.secret,
        testKey.secret,
        bearerSecret,
        basicPassword,
        rotatedSecret,
        newPassword,
        rejectedSecret,
        "Zq9X",
        "Hk3W",
        "Mw4V",
        "Rt6B",
        "Yp2K",
      ];
      for (const value of scanned) {
        expect(value).not.toBe("");
        for (const line of lines) {
          expect(line).not.toContain(value);
        }
      }
    });

    it("outbox scan: no event payload contains a key, prefix, hash, secret or base URL", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const ws = `/workspaces/${workspace.id}`;
      const agent = await createAgent(world, owner, workspace);
      await call(world, owner, "PATCH", `${ws}/agents/${agent.id}`, {
        version: 1,
        description: "tenant-description-marker",
      });
      const liveKey = await createKey(world, owner, workspace, agent);
      const testKey = await createKey(world, owner, workspace, agent, { mode: "test" });
      const bearerSecret = `token-${randomUUID()}-Zq9X`;
      const basicPassword = `pw-${randomUUID()}-Hk3W`;
      const input = bearerUpstreamInput({
        baseUrl: "https://tenant-acme-7f3k.example.com/mcp",
        credential: { secret: bearerSecret },
      });
      const bearer = await addUpstream(world, owner, workspace, input);
      const basicInput = bearerUpstreamInput({
        baseUrl: "https://tenant-basic-9d2m.example.com/mcp",
        authType: "basic",
        credential: { username: "svc-user", password: basicPassword },
      });
      const basic = await addUpstream(world, owner, workspace, basicInput);
      await setGrant(world, owner, workspace, agent, bearer);
      await call(world, owner, "DELETE", `${ws}/agents/${agent.id}/grants/${bearer.id}`);
      await call(world, owner, "POST", `${ws}/upstreams/${bearer.id}/credentials`, {
        authType: "bearer",
        credential: { secret: `token-${randomUUID()}-Mw4V` },
      });
      await call(world, owner, "PATCH", `${ws}/upstreams/${basic.id}`, {
        version: basic.version,
        status: "disabled",
      });
      await call(world, owner, "POST", `${ws}/keys/${liveKey.id}/revoke`, { reason: "rotated" });
      await call(world, owner, "DELETE", `${ws}/agents/${agent.id}`);
      await call(world, owner, "DELETE", `${ws}/upstreams/${bearer.id}`);

      const rows = await admin.$queryRaw<
        { eventType: string; topic: string; payload: Uint8Array }[]
      >`SELECT event_type AS "eventType", topic, payload FROM outbox_events`;
      const hashes = await admin.$queryRaw<{ keyHash: Uint8Array }[]>`
        SELECT key_hash AS "keyHash" FROM agent_keys`;
      expect(hashes).toHaveLength(2);
      const types = rows.map((row) => row.eventType);
      for (const expected of [
        "agent.created",
        "agent.updated",
        "agent.archived",
        "key.created",
        "key.revoked",
        "agent.grant_set",
        "agent.grant_removed",
        "upstream.created",
        "upstream.updated",
        "upstream.archived",
        "credential.rotated",
      ]) {
        expect(types, expected).toContain(expected);
      }
      expect(types.filter((type) => type === "key.created")).toHaveLength(2);
      expect(types.filter((type) => type === "key.revoked")).toHaveLength(2);
      for (const row of rows.filter((item) =>
        item.eventType.match(/^(agent|key|upstream|credential)\./),
      )) {
        expect(row.topic).toBe(CONFIG_TOPIC);
      }

      const forbidden = [
        liveKey.secret,
        testKey.secret,
        liveKey.keyPrefix,
        testKey.keyPrefix,
        bearerSecret,
        basicPassword,
        "Zq9X",
        "Hk3W",
        input.baseUrl,
        basicInput.baseUrl,
        "tenant-acme-7f3k",
        "tenant-basic-9d2m",
        "tenant-description-marker",
      ];
      const hashForms = hashes.flatMap(({ keyHash }) => {
        const buffer = Buffer.from(keyHash);
        return [buffer.toString("hex"), buffer.toString("base64"), buffer.toString("base64url")];
      });
      for (const row of rows) {
        const payload = Buffer.from(row.payload);
        const serialised = `${JSON.stringify({ ...row, payload: undefined })}${payload.toString("latin1")}`;
        for (const value of [...forbidden, ...hashForms]) {
          expect(serialised, row.eventType).not.toContain(value);
        }
        for (const { keyHash } of hashes) {
          expect(payload.includes(Buffer.from(keyHash)), row.eventType).toBe(false);
        }
      }
    });
  });

  it("an approver reading an agent never sees a key secret created by the owner", async () => {
    const { owner, workspace } = await ownerWithWorkspace();
    const agent = await createAgent(world, owner, workspace);
    const key: ICreatedKeyBody = await createKey(world, owner, workspace, agent);
    const approver = await world.joinAs(owner, workspace, "approver");

    const keys = await call(
      world,
      approver,
      "GET",
      `/workspaces/${workspace.id}/agents/${agent.id}/keys`,
    );

    expect(keys.statusCode).toBe(200);
    expect(keys.body).not.toContain(key.secret);
  });
});
