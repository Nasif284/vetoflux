import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { OpenAPIObject } from "@nestjs/swagger";
import { createTestCertificate, FakeMcpServer, type ITestCertificate } from "@vetoflux/testkit/mcp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import {
  addUpstream,
  bearerUpstreamInput,
  call,
  type IUpstreamBody,
} from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import { responseSchema, schemaProblems } from "./fixtures/openapi-schema-check.ts";
import {
  toolRoutes,
  type ISyncBody,
  type IToolBody,
  type IToolDetailBody,
  type IToolFingerprintBody,
} from "./fixtures/tools-e2e.fixtures.ts";
import {
  MCP_HOST,
  PRIVATE_ADDRESS,
  PRIVATE_HOST,
  withFakeUpstreamNetwork,
} from "./fixtures/upstream-transport.override.ts";
import {
  dataOf,
  pageOf,
  WorkspaceWorld,
  type IErrorBody,
  type InjectResponse,
  type ITestUser,
  type IWorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

const DESCRIPTION_MARKER = "description-marker-5c1e";
const CHANGED_MARKER = "changed-marker-8d2f";
const TOOL_TOPIC = "vf.tool-changes.v1";

type ListedTool = Record<string, unknown>;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function listed(name: string, description = DESCRIPTION_MARKER): ListedTool {
  return { name, title: `The ${name} tool`, description, inputSchema: { type: "object" } };
}

function codeOf(response: InjectResponse): string {
  return response.json<IErrorBody>().error.code;
}

interface IScene {
  owner: ITestUser;
  workspace: IWorkspaceBody;
  upstream: IUpstreamBody;
  /** What the fake MCP server lists; a test changes it between syncs. */
  served: ListedTool[];
  credentialValue: string;
  baseUrl: string;
}

describe("tools e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  const apps: NestFastifyApplication[] = [];
  const servers: FakeMcpServer[] = [];
  let admin: PrismaClient;
  let world: WorkspaceWorld;
  let logs: CapturedLogDestination;
  let certificate: ITestCertificate;
  let originalCertificates: string[];

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    certificate = createTestCertificate([MCP_HOST]);
    originalCertificates = getCACertificates("default");
    // Security: the transport has no CA option, so the test trusts its certificate process-wide.
    setDefaultCACertificates([...originalCertificates, certificate.cert]);
  });

  afterAll(async () => {
    setDefaultCACertificates(originalCertificates);
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    logs = new CapturedLogDestination();
    const app = await withFakeUpstreamNetwork(() =>
      aTestApp().withConfig(config).withLogDestination(logs).build(),
    );
    apps.push(app);
    world = new WorkspaceWorld(app, admin, config);
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  async function newScene(names: readonly string[] = ["search"]): Promise<IScene> {
    const served = names.map((name) => listed(name));
    const server = await FakeMcpServer.start({
      ...certificate,
      transport: "streamable_http",
      pages: [served],
    });
    servers.push(server);
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const credentialValue = `token-${randomUUID()}-Zq9X`;
    const baseUrl = `https://${MCP_HOST}:${String(server.port)}/mcp`;
    const input = bearerUpstreamInput({ baseUrl, credential: { secret: credentialValue } });
    const upstream = await addUpstream(world, owner, workspace, input);
    return { owner, workspace, upstream, served, credentialValue, baseUrl };
  }

  function testBody(scene: Pick<IScene, "baseUrl" | "credentialValue">): object {
    const { baseUrl, credentialValue } = scene;
    return {
      kind: "mcp_remote",
      baseUrl,
      transport: "streamable_http",
      authType: "bearer",
      credential: { secret: credentialValue },
    };
  }

  function syncUrl({ workspace, upstream }: IScene): string {
    return `/workspaces/${workspace.id}/upstreams/${upstream.id}/sync-tools`;
  }

  async function sync(scene: IScene): Promise<ISyncBody> {
    const response = await call(world, scene.owner, "POST", syncUrl(scene));
    expect(response.statusCode).toBe(200);
    return dataOf<ISyncBody>(response);
  }

  async function toolsOf({ owner, workspace }: IScene): Promise<IToolBody[]> {
    const response = await call(world, owner, "GET", `/workspaces/${workspace.id}/tools`);
    expect(response.statusCode).toBe(200);
    return pageOf<IToolBody>(response).data;
  }

  async function toolNamed(scene: IScene, name: string): Promise<IToolBody> {
    const tool = (await toolsOf(scene)).find((item) => item.name === name);
    if (tool === undefined) {
      throw new Error("test setup: the tool is not listed");
    }
    return tool;
  }

  function toolUrl({ workspace }: IScene, tool: IToolBody): string {
    return `/workspaces/${workspace.id}/tools/${tool.id}`;
  }

  function review(
    scene: IScene,
    tool: IToolBody,
    decision: "approve" | "reject",
    fingerprintId = tool.currentFingerprintId,
  ): Promise<InjectResponse> {
    const url = `${toolUrl(scene, tool)}/fingerprints/${fingerprintId}/${decision}`;
    return call(world, scene.owner, "POST", url);
  }

  async function versionsOf(scene: IScene, tool: IToolBody): Promise<IToolFingerprintBody[]> {
    const url = `${toolUrl(scene, tool)}/fingerprints`;
    const response = await call(world, scene.owner, "GET", url);
    expect(response.statusCode).toBe(200);
    return pageOf<IToolFingerprintBody>(response).data;
  }

  function idsOf(scene: IScene, tool: IToolBody) {
    return {
      workspaceId: scene.workspace.id,
      upstreamId: scene.upstream.id,
      toolId: tool.id,
      fingerprintId: tool.currentFingerprintId,
    };
  }

  describe("access", () => {
    it("every new route answers 401 without an access token", async () => {
      const id = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
      const routes = toolRoutes(
        {
          workspaceId: `ws_${id}`,
          upstreamId: `up_${id}`,
          toolId: `tool_${id}`,
          fingerprintId: `fp_${id}`,
        },
        {},
      );

      for (const route of routes) {
        const response = await call(world, null, route.method, route.url, route.payload);

        expect(response.statusCode, route.name).toBe(401);
      }
      expect(routes).toHaveLength(8);
    });

    it.each(["approver", "viewer"] as const)(
      "every write route answers 403 to an %s, reads answer 200, and nothing changes",
      async (role) => {
        const scene = await newScene();
        await sync(scene);
        const before = await toolNamed(scene, "search");
        const member = await world.joinAs(scene.owner, scene.workspace, role);
        const requestsBefore = servers[0]?.requests.length;

        for (const route of toolRoutes(idsOf(scene, before), testBody(scene))) {
          const response = await call(world, member, route.method, route.url, route.payload);

          const expected = route.method === "GET" ? 200 : 403;
          expect(response.statusCode, route.name).toBe(expected);
          if (expected === 403) {
            expect(codeOf(response), route.name).toBe("VF_FORBIDDEN");
          }
        }

        expect(await toolsOf(scene)).toEqual([before]);
        expect(servers[0]?.requests.length).toBe(requestsBefore);
      },
    );

    it("every new route answers 404 for an id from another workspace, and 403 inside that workspace (8-route matrix)", async () => {
      const mine = await newScene();
      const theirs = await newScene(["foreign_tool"]);
      await sync(mine);
      await sync(theirs);
      const myTool = await toolNamed(mine, "search");
      const theirTool = await toolNamed(theirs, "foreign_tool");
      const theirIds = idsOf(theirs, theirTool);

      const inTheirWorkspace = toolRoutes(theirIds, testBody(theirs));
      const inMyWorkspace = toolRoutes(
        { ...theirIds, workspaceId: mine.workspace.id },
        testBody(mine),
      ).filter((route) => !["test connection", "list tools"].includes(route.name));
      const theirFingerprintOnMyTool = toolRoutes(
        { ...idsOf(mine, myTool), fingerprintId: theirIds.fingerprintId },
        testBody(mine),
      ).filter((route) => ["approve", "reject"].includes(route.name));

      expect(inTheirWorkspace).toHaveLength(8);
      expect(inMyWorkspace).toHaveLength(6);
      expect(theirFingerprintOnMyTool).toHaveLength(2);
      for (const route of inTheirWorkspace) {
        const response = await call(world, mine.owner, route.method, route.url, route.payload);

        expect(response.statusCode, route.name).toBe(403);
        expect(codeOf(response)).toBe("VF_FORBIDDEN");
        expect(response.body).not.toContain("foreign_tool");
      }
      for (const route of [...inMyWorkspace, ...theirFingerprintOnMyTool]) {
        const response = await call(world, mine.owner, route.method, route.url, route.payload);

        expect(response.statusCode, `${route.name} ${route.url}`).toBe(404);
        expect(codeOf(response)).toBe("VF_NOT_FOUND");
        expect(response.body).not.toContain("foreign_tool");
      }

      const byTheirUpstream = await call(
        world,
        mine.owner,
        "GET",
        `/workspaces/${mine.workspace.id}/tools?upstreamId=${theirs.upstream.id}`,
      );
      expect(byTheirUpstream.statusCode).toBe(200);
      expect(pageOf<IToolBody>(byTheirUpstream).data).toEqual([]);
      expect(await toolsOf(mine)).toEqual([myTool]);
      expect(await toolsOf(theirs)).toEqual([theirTool]);
    });
  });

  describe("refused requests", () => {
    it("test and sync answer 422 VF_UPSTREAM_UNREACHABLE for an upstream on a private address, with no address in the body", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const baseUrl = `https://${PRIVATE_HOST}/mcp`;
      const upstream = await addUpstream(world, owner, workspace, bearerUpstreamInput({ baseUrl }));
      const ws = `/workspaces/${workspace.id}`;

      const tested = await call(
        world,
        owner,
        "POST",
        `${ws}/upstreams/test`,
        testBody({ baseUrl, credentialValue: "made-up-token" }),
      );
      const synced = await call(world, owner, "POST", `${ws}/upstreams/${upstream.id}/sync-tools`);
      const unknownHost = await call(
        world,
        owner,
        "POST",
        `${ws}/upstreams/test`,
        testBody({ baseUrl: "https://nowhere.test/mcp", credentialValue: "made-up-token" }),
      );

      for (const response of [tested, synced, unknownHost]) {
        expect(response.statusCode).toBe(422);
        expect(codeOf(response)).toBe("VF_UPSTREAM_UNREACHABLE");
        expect(response.body).not.toContain(PRIVATE_ADDRESS);
        expect(response.body).not.toContain(PRIVATE_HOST);
      }
      expect(tested.json<IErrorBody>().message).toBe(unknownHost.json<IErrorBody>().message);
      const list = await call(world, owner, "GET", `${ws}/tools`);
      expect(pageOf<IToolBody>(list).data).toEqual([]);
    });

    it("PATCH with status held or unknown fields (currentFingerprintId, labelSource) answers 400", async () => {
      const scene = await newScene();
      await sync(scene);
      const tool = await toolNamed(scene, "search");

      for (const change of [
        { status: "held" },
        { currentFingerprintId: tool.currentFingerprintId },
        { approvedFingerprintId: tool.currentFingerprintId },
        { labelSource: "confirmed" },
      ]) {
        const response = await call(world, scene.owner, "PATCH", toolUrl(scene, tool), {
          version: tool.version,
          ...change,
        });

        expect(response.statusCode).toBe(400);
        expect(codeOf(response)).toBe("VF_VALIDATION_FAILED");
      }
      expect(await toolNamed(scene, "search")).toEqual(tool);
    });

    it("a second review answers 409 VF_ALREADY_REVIEWED, and approving a replaced definition answers 409 VF_CONFLICT", async () => {
      const scene = await newScene();
      await sync(scene);
      const first = await toolNamed(scene, "search");
      scene.served.splice(0, 1, listed("search", CHANGED_MARKER));
      await sync(scene);
      const second = await toolNamed(scene, "search");

      const replaced = await review(scene, first, "approve");
      const rejected = await review(scene, second, "reject");
      const again = await review(scene, second, "approve");

      expect([replaced, rejected, again].map((response) => response.statusCode)).toEqual([
        409, 200, 409,
      ]);
      expect(codeOf(replaced)).toBe("VF_CONFLICT");
      expect(codeOf(again)).toBe("VF_ALREADY_REVIEWED");
      expect(await toolNamed(scene, "search")).toMatchObject({
        status: "held",
        approvedFingerprintId: null,
      });
    });

    it("a tool PATCH with a stale version answers 409 VF_VERSION_CONFLICT", async () => {
      const scene = await newScene();
      await sync(scene);
      const tool = await toolNamed(scene, "search");
      const url = toolUrl(scene, tool);
      const body = { version: tool.version, writesData: false };

      const first = await call(world, scene.owner, "PATCH", url, body);
      const stale = await call(world, scene.owner, "PATCH", url, { ...body, writesData: true });

      expect(first.statusCode).toBe(200);
      expect(stale.statusCode).toBe(409);
      expect(codeOf(stale)).toBe("VF_VERSION_CONFLICT");
      expect((await toolNamed(scene, "search")).labels["writesData"]).toBe(false);
    });
  });

  describe("from discovery to review", () => {
    it("holds a new tool until its definition is approved, and holds it again when it changes", async () => {
      const scene = await newScene(["search", "write"]);

      expect(await sync(scene)).toMatchObject({ added: 2, held: 2, toolCount: 2 });
      const found = await toolNamed(scene, "search");
      expect(found).toMatchObject({
        status: "held",
        heldReason: "new",
        labelSource: "suggested",
        labels: { readsPrivate: true, writesData: true, canReceivePii: false },
      });
      const approved = await review(scene, found, "approve");
      expect(approved.statusCode).toBe(200);
      expect(dataOf<IToolBody>(approved)).toMatchObject({ status: "active", heldReason: null });

      scene.served.splice(0, 2, listed("search", CHANGED_MARKER));
      expect(await sync(scene)).toMatchObject({ changed: 1, removed: 1, held: 1, toolCount: 1 });
      const changed = await toolNamed(scene, "search");
      expect(changed).toMatchObject({
        status: "held",
        heldReason: "changed",
        approvedFingerprintId: found.currentFingerprintId,
      });
      expect((await toolsOf(scene)).map((tool) => tool.name)).toEqual(["search"]);
      const detail = await call(world, scene.owner, "GET", toolUrl(scene, changed));
      expect(dataOf<IToolDetailBody>(detail).currentDefinition).toEqual(scene.served[0]);

      const versions = await versionsOf(scene, changed);
      expect(versions).toHaveLength(2);
      const current = versions.find((version) => version.isCurrent);
      const previous = versions.find((version) => version.isApproved);
      expect(current).toMatchObject({
        id: changed.currentFingerprintId,
        status: "pending_review",
        reviewedBy: null,
        definition: scene.served[0],
      });
      expect(previous).toMatchObject({
        id: found.currentFingerprintId,
        status: "approved",
        reviewedBy: scene.owner.publicId,
      });
      expect(current?.schemaHash).toBe(previous?.schemaHash);
      expect(current?.descriptionHash).not.toBe(previous?.descriptionHash);

      const reviewed = await review(scene, changed, "approve");
      expect(dataOf<IToolBody>(reviewed)).toMatchObject({
        status: "active",
        approvedFingerprintId: changed.currentFingerprintId,
      });
    });

    it("every successful answer matches the committed OpenAPI document", async () => {
      const document = JSON.parse(
        readFileSync(new URL("../../openapi.json", import.meta.url), "utf8"),
      ) as OpenAPIObject;
      const scene = await newScene(["search", "write"]);
      await sync(scene);
      const search = await toolNamed(scene, "search");
      const write = await toolNamed(scene, "write");
      const forSearch = toolRoutes(idsOf(scene, search), testBody(scene));
      const forWrite = toolRoutes(idsOf(scene, write), testBody(scene));
      const routes = [
        ...forSearch.filter((route) => route.name !== "reject"),
        ...forWrite.filter((route) => route.name === "reject"),
      ];

      expect(routes).toHaveLength(8);
      for (const route of routes) {
        const response = await call(world, scene.owner, route.method, route.url, route.payload);
        const method = route.method.toLowerCase() as "get" | "post" | "patch";
        const path = `/api/v1/workspaces/{ws}${route.documented}`;
        const schema = responseSchema(document, method, path, 200);

        expect(response.statusCode, route.name).toBe(200);
        expect(schema, route.name).toBeDefined();
        expect(schemaProblems(document, schema ?? {}, response.json()), route.name).toEqual([]);
        expect(response.body, route.name).not.toContain(scene.credentialValue);
      }
    });
  });

  describe("what leaves the service", () => {
    async function runEverything(scene: IScene): Promise<void> {
      const ws = `/workspaces/${scene.workspace.id}`;
      const tested = await call(
        world,
        scene.owner,
        "POST",
        `${ws}/upstreams/test`,
        testBody(scene),
      );
      expect(tested.statusCode).toBe(200);
      await sync(scene);
      const search = await toolNamed(scene, "search");
      const write = await toolNamed(scene, "write");
      const patched = await call(world, scene.owner, "PATCH", toolUrl(scene, search), {
        version: search.version,
        sendsExternal: false,
      });
      const approved = await review(scene, search, "approve");
      const rejected = await review(scene, write, "reject");
      scene.served.splice(0, 2, listed("search", CHANGED_MARKER));
      await sync(scene);
      scene.served.splice(0, 1, { name: "broken" });
      const invalid = await call(world, scene.owner, "POST", syncUrl(scene));

      expect([patched, approved, rejected].map((response) => response.statusCode)).toEqual([
        200, 200, 200,
      ]);
      expect(invalid.statusCode).toBe(422);
      expect(codeOf(invalid)).toBe("VF_UPSTREAM_INVALID_RESPONSE");
      const sent = servers[0]?.requests.map((request) => request.headers.authorization);
      expect(sent).toContain(`Bearer ${scene.credentialValue}`);
    }

    it("log scan: no submitted secret, password or credential header appears in any log line", async () => {
      const scene = await newScene(["search", "write"]);
      const password = `pw-${randomUUID()}-Hk3W`;
      const basic = await call(
        world,
        scene.owner,
        "POST",
        `/workspaces/${scene.workspace.id}/upstreams/test`,
        {
          ...testBody(scene),
          authType: "basic",
          credential: { username: "svc-user", password },
        },
      );
      expect(basic.statusCode).toBe(200);
      const basicHeader = Buffer.from(`svc-user:${password}`).toString("base64");
      expect(servers[0]?.requests.at(-1)?.headers.authorization).toBe(`Basic ${basicHeader}`);
      await runEverything(scene);

      const lines = logs.lines();
      expect(lines.length).toBeGreaterThan(0);
      for (const value of [
        scene.credentialValue,
        password,
        basicHeader,
        DESCRIPTION_MARKER,
        CHANGED_MARKER,
      ]) {
        for (const line of lines) {
          expect(line).not.toContain(value);
        }
      }
    });

    it("outbox scan: no ToolChanged or ConfigChanged payload contains a credential, base URL or definition text", async () => {
      const scene = await newScene(["search", "write"]);
      await runEverything(scene);

      const rows = await admin.$queryRaw<
        { eventType: string; topic: string; payload: Uint8Array }[]
      >`SELECT event_type AS "eventType", topic, payload FROM outbox_events`;
      const toolRows = rows.filter((row) => row.topic === TOOL_TOPIC);
      expect(toolRows).toHaveLength(6);
      expect(rows.map((row) => row.eventType)).toContain("tool.updated");
      for (const row of rows) {
        const payload = Buffer.from(row.payload).toString("latin1");
        for (const value of [
          scene.credentialValue,
          "Zq9X",
          scene.baseUrl,
          MCP_HOST,
          DESCRIPTION_MARKER,
          CHANGED_MARKER,
          "inputSchema",
        ]) {
          expect(payload, row.eventType).not.toContain(value);
        }
      }
    });
  });
});
