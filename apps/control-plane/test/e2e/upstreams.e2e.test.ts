import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import {
  addUpstream,
  bearerUpstreamInput,
  call,
  createAgent,
  propertyNames,
  setGrant,
  type IUpstreamBody,
  type IUpstreamDetailBody,
} from "./fixtures/agents-upstreams-e2e.fixtures.ts";
import {
  dataOf,
  pageOf,
  WorkspaceWorld,
  type IErrorBody,
  type InjectResponse,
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

const NEVER_RETURNED = ["ciphertext", "nonce", "wrappeddek", "wrapped_dek", "kekid", "kek_id"];

interface IOpenApiDocument {
  paths: Record<string, Record<string, unknown>>;
  components: {
    schemas: Record<string, { properties?: Record<string, unknown> } | undefined>;
  };
}

describe("upstreams e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  const apps: NestFastifyApplication[] = [];
  let admin: PrismaClient;
  let world: WorkspaceWorld;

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
    const app = await aTestApp().withConfig(config).build();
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

  function expectNoCredentialMaterial(responses: InjectResponse[], submitted: string[]): void {
    for (const response of responses) {
      const body = response.body.toLowerCase();
      for (const name of NEVER_RETURNED) {
        expect(body, name).not.toContain(name);
      }
      for (const value of submitted) {
        expect(response.body).not.toContain(value);
      }
      const names = propertyNames(response.json()).map((name) => name.toLowerCase());
      expect(names).not.toContain("secret");
      expect(names).not.toContain("password");
      expect(names).not.toContain("credential");
    }
  }

  describe("validation", () => {
    it("add upstream answers 400 for a credential containing a newline, and the error body does not contain the credential", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const submitted = `line-one-${randomUUID()}`;

      const response = await call(world, owner, "POST", `/workspaces/${workspace.id}/upstreams`, {
        ...bearerUpstreamInput(),
        credential: { secret: `${submitted}\nX-Injected: yes` },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json<IErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      expect(response.body).not.toContain(submitted);
      expect(response.body).not.toContain("X-Injected");
      const listed = await call(world, owner, "GET", `/workspaces/${workspace.id}/upstreams`);
      expect(pageOf<IUpstreamBody>(listed).data).toEqual([]);
    });

    it("unknown body fields (kekId, status unreachable) answer 400 and change nothing", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const ws = `/workspaces/${workspace.id}`;
      const upstream = await addUpstream(world, owner, workspace);

      const withKekId = await call(world, owner, "POST", `${ws}/upstreams`, {
        ...bearerUpstreamInput(),
        kekId: "local-attacker",
      });
      const unreachable = await call(world, owner, "PATCH", `${ws}/upstreams/${upstream.id}`, {
        version: 1,
        status: "unreachable",
      });
      const withWorkspaceId = await call(world, owner, "PATCH", `${ws}/upstreams/${upstream.id}`, {
        version: 1,
        workspaceId: randomUUID(),
      });

      for (const response of [withKekId, unreachable, withWorkspaceId]) {
        expect(response.statusCode).toBe(400);
        expect(response.json<IErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      }
      const listed = await call(world, owner, "GET", `${ws}/upstreams`);
      expect(pageOf<IUpstreamBody>(listed).data).toEqual([
        expect.objectContaining({ id: upstream.id, status: "active", version: 1 }),
      ]);
    });

    it.each([
      ["origin", "https://attacker.example.net/mcp"],
      ["path", "/another-tenant"],
    ])("changing the base URL %s without a credential answers 400", async (_part, target) => {
      const { owner, workspace } = await ownerWithWorkspace();
      const upstream = await addUpstream(world, owner, workspace);

      const response = await call(
        world,
        owner,
        "PATCH",
        `/workspaces/${workspace.id}/upstreams/${upstream.id}`,
        { version: 1, baseUrl: new URL(target, upstream.baseUrl ?? undefined).toString() },
      );

      expect(response.statusCode).toBe(400);
      expect(response.json<IErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      expect(response.body).not.toContain(target);
    });
  });

  describe("versions and use", () => {
    it("PATCH with a stale version answers 409 VF_VERSION_CONFLICT and changes nothing", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const upstream = await addUpstream(world, owner, workspace);
      const url = `/workspaces/${workspace.id}/upstreams/${upstream.id}`;
      const first = await call(world, owner, "PATCH", url, { version: 1, status: "disabled" });
      expect(first.statusCode).toBe(200);
      expect(dataOf<IUpstreamBody>(first)).toMatchObject({ status: "disabled", version: 2 });

      const stale = await call(world, owner, "PATCH", url, { version: 1, status: "active" });

      expect(stale.statusCode).toBe(409);
      expect(stale.json<IErrorBody>().error.code).toBe("VF_VERSION_CONFLICT");
      const after = await call(world, owner, "GET", url);
      expect(dataOf<IUpstreamBody>(after)).toMatchObject({ status: "disabled", version: 2 });
    });

    it("archive upstream with a grant answers 409 VF_IN_USE, and succeeds after the grant is removed", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const ws = `/workspaces/${workspace.id}`;
      const agent = await createAgent(world, owner, workspace);
      const upstream = await addUpstream(world, owner, workspace);
      await setGrant(world, owner, workspace, agent, upstream);

      const blocked = await call(world, owner, "DELETE", `${ws}/upstreams/${upstream.id}`);

      expect(blocked.statusCode).toBe(409);
      expect(blocked.json<IErrorBody>().error.code).toBe("VF_IN_USE");
      const detail = await call(world, owner, "GET", `${ws}/upstreams/${upstream.id}`);
      expect(dataOf<IUpstreamDetailBody>(detail)).toMatchObject({
        status: "active",
        grantedAgents: [{ agentId: agent.id, agentName: agent.name }],
      });
      await call(world, owner, "DELETE", `${ws}/agents/${agent.id}/grants/${upstream.id}`);
      const archived = await call(world, owner, "DELETE", `${ws}/upstreams/${upstream.id}`);
      expect(archived.statusCode).toBe(200);
      const listed = await call(world, owner, "GET", `${ws}/upstreams`);
      expect(pageOf<IUpstreamBody>(listed).data).toEqual([]);
      const again = await call(world, owner, "DELETE", `${ws}/upstreams/${upstream.id}`);
      expect(again.statusCode).toBe(409);
      expect(again.json<IErrorBody>().error.code).toBe("VF_CONFLICT");
    });
  });

  describe("responses", () => {
    it("no upstream response contains ciphertext, nonce, wrappedDek, kekId or the submitted secret", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const ws = `/workspaces/${workspace.id}`;
      const firstSecret = `token-${randomUUID()}-Zq9X`;
      const rotatedSecret = `token-${randomUUID()}-Mw4V`;
      const patchedSecret = `token-${randomUUID()}-Rt6B`;
      const input = bearerUpstreamInput({ credential: { secret: firstSecret } });

      const created = await call(world, owner, "POST", `${ws}/upstreams`, input);
      const upstream = dataOf<IUpstreamBody>(created);
      const url = `${ws}/upstreams/${upstream.id}`;
      const listed = await call(world, owner, "GET", `${ws}/upstreams`);
      const got = await call(world, owner, "GET", url);
      const patched = await call(world, owner, "PATCH", url, {
        version: upstream.version,
        credential: { secret: patchedSecret },
      });
      const rotated = await call(world, owner, "POST", `${url}/credentials`, {
        authType: "bearer",
        credential: { secret: rotatedSecret },
      });
      const archived = await call(world, owner, "DELETE", url);

      const responses = [created, listed, got, patched, rotated, archived];
      expect(responses.map((response) => response.statusCode)).toEqual([
        201, 200, 200, 200, 201, 200,
      ]);
      expectNoCredentialMaterial(responses, [firstSecret, rotatedSecret, patchedSecret]);
    });

    it("no basic upstream response contains the submitted password", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const password = `pw-${randomUUID()}-Hk3W`;

      const created = await call(world, owner, "POST", `/workspaces/${workspace.id}/upstreams`, {
        ...bearerUpstreamInput(),
        authType: "basic",
        credential: { username: "svc-user", password },
      });

      expect(created.statusCode).toBe(201);
      expectNoCredentialMaterial([created], [password]);
    });
  });

  describe("smoke", () => {
    it("adds, lists, gets, updates and archives an upstream", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const ws = `/workspaces/${workspace.id}`;
      const input = bearerUpstreamInput();
      const upstream = await addUpstream(world, owner, workspace, input);
      expect(upstream).toMatchObject({
        name: input.name,
        kind: "mcp_remote",
        baseUrl: input.baseUrl,
        transport: "streamable_http",
        authType: "bearer",
        status: "active",
        credentialVersion: 1,
        credentialHint: "Zq9X",
        version: 1,
      });
      expect(upstream.id.startsWith("up_")).toBe(true);

      const listed = await call(world, owner, "GET", `${ws}/upstreams?kind=mcp_remote`);
      expect(pageOf<IUpstreamBody>(listed).data.map((item) => item.id)).toEqual([upstream.id]);
      const otherKind = await call(world, owner, "GET", `${ws}/upstreams?kind=llm_provider`);
      expect(pageOf<IUpstreamBody>(otherKind).data).toEqual([]);
      const detail = await call(world, owner, "GET", `${ws}/upstreams/${upstream.id}`);
      expect(dataOf<IUpstreamDetailBody>(detail)).toMatchObject({
        id: upstream.id,
        grantedAgents: [],
      });

      const updated = await call(world, owner, "PATCH", `${ws}/upstreams/${upstream.id}`, {
        version: 1,
        status: "disabled",
      });
      expect(dataOf<IUpstreamBody>(updated)).toMatchObject({ status: "disabled", version: 2 });
      const archived = await call(world, owner, "DELETE", `${ws}/upstreams/${upstream.id}`);
      expect(archived.statusCode).toBe(200);
    });

    it("a taken upstream name answers 409 VF_CONFLICT", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const input = bearerUpstreamInput();
      await addUpstream(world, owner, workspace, input);

      const second = await call(world, owner, "POST", `/workspaces/${workspace.id}/upstreams`, {
        ...input,
        baseUrl: "https://other.example.com/mcp",
      });

      expect(second.statusCode).toBe(409);
      expect(second.json<IErrorBody>().error.code).toBe("VF_CONFLICT");
    });

    it("a secret shorter than 16 characters has an empty hint", async () => {
      const { owner, workspace } = await ownerWithWorkspace();

      const upstream = await addUpstream(
        world,
        owner,
        workspace,
        bearerUpstreamInput({ credential: { secret: "short-token" } }),
      );

      expect(upstream.credentialHint).toBe("");
    });

    it("rotate credential bumps credentialVersion and changes the hint", async () => {
      const { owner, workspace } = await ownerWithWorkspace();
      const upstream = await addUpstream(world, owner, workspace);

      const rotated = await call(
        world,
        owner,
        "POST",
        `/workspaces/${workspace.id}/upstreams/${upstream.id}/credentials`,
        { authType: "bearer", credential: { secret: `token-${randomUUID()}-Mw4V` } },
      );

      expect(rotated.statusCode).toBe(201);
      expect(dataOf<IUpstreamBody>(rotated)).toMatchObject({
        id: upstream.id,
        credentialVersion: 2,
        credentialHint: "Mw4V",
      });
    });
  });

  describe("openapi.json", () => {
    const document = JSON.parse(
      readFileSync(new URL("../../openapi.json", import.meta.url), "utf8"),
    ) as IOpenApiDocument;
    const routes = [
      ["post", "/api/v1/workspaces/{ws}/agents"],
      ["get", "/api/v1/workspaces/{ws}/agents"],
      ["get", "/api/v1/workspaces/{ws}/agents/{agentId}"],
      ["patch", "/api/v1/workspaces/{ws}/agents/{agentId}"],
      ["delete", "/api/v1/workspaces/{ws}/agents/{agentId}"],
      ["post", "/api/v1/workspaces/{ws}/agents/{agentId}/keys"],
      ["get", "/api/v1/workspaces/{ws}/agents/{agentId}/keys"],
      ["post", "/api/v1/workspaces/{ws}/keys/{keyId}/revoke"],
      ["put", "/api/v1/workspaces/{ws}/agents/{agentId}/grants/{upstreamId}"],
      ["delete", "/api/v1/workspaces/{ws}/agents/{agentId}/grants/{upstreamId}"],
      ["post", "/api/v1/workspaces/{ws}/upstreams"],
      ["get", "/api/v1/workspaces/{ws}/upstreams"],
      ["get", "/api/v1/workspaces/{ws}/upstreams/{upstreamId}"],
      ["patch", "/api/v1/workspaces/{ws}/upstreams/{upstreamId}"],
      ["delete", "/api/v1/workspaces/{ws}/upstreams/{upstreamId}"],
      ["post", "/api/v1/workspaces/{ws}/upstreams/{upstreamId}/credentials"],
    ] as const;

    it.each(routes)("documents %s %s", (method, path) => {
      expect(document.paths[path]?.[method]).toBeDefined();
    });

    it("no response schema has a secret field except CreatedAgentKeyResponse.secret", () => {
      const forbidden = new Set([
        "secret",
        "password",
        "credential",
        "keyHash",
        "ciphertext",
        "nonce",
        "wrappedDek",
        "kekId",
      ]);
      const offenders = Object.entries(document.components.schemas)
        .filter(([name]) => name.endsWith("Response"))
        .flatMap(([name, schema]) =>
          Object.keys(schema?.properties ?? {})
            .filter((property) => forbidden.has(property))
            .map((property) => `${name}.${property}`),
        );

      expect(offenders).toEqual(["CreatedAgentKeyResponse.secret"]);
    });
  });
});
