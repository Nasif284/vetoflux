import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { InMemoryAgentsTransaction } from "../../../../../../test/fakes/agents/services/in-memory-agents-transaction.ts";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import {
  WORKSPACE_AUTHORIZER,
  WorkspaceAccessGuard,
} from "../../../../../shared/interface/http/guards/workspace-access.guard.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { createValidationPipe } from "../../../../../shared/interface/http/pipes/validation.pipe.ts";
import { REMOVE_AGENT_GRANT } from "../../../application/ports/use-cases/remove-agent-grant.use-case.port.ts";
import { SET_AGENT_GRANT } from "../../../application/ports/use-cases/set-agent-grant.use-case.port.ts";
import { ArchiveAgentUseCase } from "../../../application/use-cases/archive-agent.use-case.ts";
import { CreateAgentUseCase } from "../../../application/use-cases/create-agent.use-case.ts";
import { RemoveAgentGrantUseCase } from "../../../application/use-cases/remove-agent-grant.use-case.ts";
import { SetAgentGrantUseCase } from "../../../application/use-cases/set-agent-grant.use-case.ts";
import { AgentEnvironments } from "../../../domain/enums/agent-environment.enum.ts";
import { ToolScopes } from "../../../domain/enums/tool-scope.enum.ts";
import {
  GrantableUpstreamKinds,
  type GrantableUpstreamKind,
} from "../../../domain/enums/grantable-upstream-kind.enum.ts";
import { AgentGrantsController } from "./agent-grants.controller.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;
const UPSTREAM_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const LLM_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f02";

const GRANT_KEYS = [
  "allowedModels",
  "allowedToolNames",
  "createdAt",
  "maxOutputTokens",
  "toolScope",
  "updatedAt",
  "upstreamId",
  "upstreamName",
];

type LightMyRequestResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(response.json());
}

function dataOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(bodyOf(response)["data"]);
}

function errorOf(response: { json(): unknown }): Record<string, unknown> {
  return asRecord(asRecord(response.json())["error"]);
}

function keysOf(data: Record<string, unknown>): string[] {
  return Object.keys(data)
    .filter((key) => key !== "request_id")
    .sort();
}

function workspaceUuid(n: number): string {
  return `0193a5e0-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function grantsPath(agentUuid: string, n = WS): string {
  return `/workspaces/ws_${workspaceUuid(n)}/agents/agt_${agentUuid}/grants`;
}

function grantPath(agentUuid: string, upstreamId = `up_${UPSTREAM_UUID}`, n = WS): string {
  return `${grantsPath(agentUuid, n)}/${upstreamId}`;
}

async function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const grants: { userId: string; workspaceId: string; action: string }[] = [];
  const authorizer = new FakeWorkspaceAuthorizer(["read", "manage_agents"], grants);
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const setGrant = new SetAgentGrantUseCase({ transaction, ids, clock });
  const archiveAgent = new ArchiveAgentUseCase({ transaction, clock });

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [AgentGrantsController],
    providers: [
      { provide: SET_AGENT_GRANT, useValue: setGrant },
      {
        provide: REMOVE_AGENT_GRANT,
        useValue: new RemoveAgentGrantUseCase({ transaction, clock }),
      },
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(new Map([["good-token", USER_ID]])),
      },
      { provide: WORKSPACE_AUTHORIZER, useValue: authorizer },
      { provide: APP_GUARD, useClass: AuthenticationGuard },
      { provide: APP_GUARD, useClass: WorkspaceAccessGuard },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
      { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
      { provide: APP_PIPE, useFactory: createValidationPipe },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;

  function grant(action: string, ws = WS): void {
    grants.push({ userId: USER_ID, workspaceId: workspaceUuid(ws), action });
  }

  function grantRole(role: "viewer" | "approver" | "admin", ws = WS): void {
    grant("read", ws);
    if (role === "approver") {
      grant("decide_approvals", ws);
    }
    if (role === "admin") {
      grant("manage_agents", ws);
    }
  }

  async function seedAgent(name = "support-bot", ws = WS): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(ws)),
      userId: UserId.create(USER_ID),
      ip: null,
      name,
      environment: AgentEnvironments.PRODUCTION,
    });
    return result.id;
  }

  function seedUpstream(
    options: {
      id?: string;
      kind?: GrantableUpstreamKind;
      name?: string;
      archived?: boolean;
      ws?: number;
    } = {},
  ): string {
    const id = options.id ?? UPSTREAM_UUID;
    store.upstreams.push({
      workspaceId: workspaceUuid(options.ws ?? WS),
      id,
      kind: options.kind ?? GrantableUpstreamKinds.MCP_REMOTE,
      name: options.name ?? "github-mcp",
      archived: options.archived ?? false,
    });
    return id;
  }

  function seedTools(...names: string[]): void {
    for (const name of names) {
      store.tools.push({ upstreamId: UPSTREAM_UUID, name, archived: false });
    }
  }

  async function seedGrant(agentId: string): Promise<void> {
    await setGrant.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(WS)),
      userId: UserId.create(USER_ID),
      ip: null,
      agentId,
      upstreamId: UPSTREAM_UUID,
      toolScope: ToolScopes.ALL,
    });
  }

  async function archive(agentId: string): Promise<void> {
    await archiveAgent.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(WS)),
      userId: UserId.create(USER_ID),
      ip: null,
      agentId,
    });
  }

  return {
    nest: created,
    store,
    grant,
    grantRole,
    seedAgent,
    seedUpstream,
    seedTools,
    seedGrant,
    archive,
    put: (
      url: string,
      payload: Record<string, unknown>,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> => created.inject({ method: "PUT", url, headers, payload }),
    del: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "DELETE", url, headers }),
  };
}

describe("PUT /workspaces/:ws/agents/:agentId/grants/:upstreamId", () => {
  it("returns 401 without a bearer token", async () => {
    const { put, seedAgent, seedUpstream, store } = await setup();
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), { toolScope: "all" }, {});

    expect(response.statusCode).toBe(401);
    expect(store.grants).toHaveLength(0);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { put, seedAgent, seedUpstream } = await setup();
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(
      `/workspaces/ws_123/agents/agt_${agentId}/grants/up_${UPSTREAM_UUID}`,
      { toolScope: "all" },
    );

    expect(response.statusCode).toBe(404);
  });

  it.each(["viewer", "approver"] as const)(
    "returns 403 VF_FORBIDDEN for an %s, and stores nothing",
    async (role) => {
      const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
      grantRole(role);
      const agentId = await seedAgent();
      seedUpstream();

      const response = await put(grantPath(agentId), { toolScope: "all" });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(store.grants).toHaveLength(0);
    },
  );

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an up_ id", "up_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "agt_123"],
  ])("returns 404 for a malformed agent id (%s) without echoing it", async (_n, id) => {
    const { put, grantRole, seedUpstream, store } = await setup();
    grantRole("admin");
    seedUpstream();

    const response = await put(
      `/workspaces/ws_${workspaceUuid(WS)}/agents/${id}/grants/up_${UPSTREAM_UUID}`,
      { toolScope: "all" },
    );

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(response.body).not.toContain(id);
    expect(store.grants).toHaveLength(0);
  });

  it.each([
    ["a bare UUID", UPSTREAM_UUID],
    ["an agt_ id", `agt_${UPSTREAM_UUID}`],
    ["a short id", "up_123"],
    ["an upper-case UUID", `up_${UPSTREAM_UUID.toUpperCase()}`],
  ])("returns 404 for a malformed upstream id (%s) without echoing it", async (_n, id) => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId, id), { toolScope: "all" });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(response.body).not.toContain(id);
    expect(store.grants).toHaveLength(0);
  });

  it("returns the same 404 for an agent of another workspace and stores nothing", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const foreign = await seedAgent("support-bot", OTHER_WS);
    seedUpstream();

    const response = await put(grantPath(foreign), { toolScope: "all" });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 404 for an upstream of another workspace and stores nothing", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream({ ws: OTHER_WS });

    const response = await put(grantPath(agentId), { toolScope: "all" });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 404 for an unknown or archived upstream and stores nothing", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream({ archived: true });

    const archived = await put(grantPath(agentId), { toolScope: "all" });
    const unknown = await put(grantPath(agentId, "up_0193a5e0-0000-7000-8000-0000000000ff"), {
      toolScope: "all",
    });

    expect(archived.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(store.grants).toHaveLength(0);
  });

  it.each([
    ["workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["agentId", { agentId: "agt_0193a5e0-0000-7000-8000-000000000099" }],
    ["upstreamId", { upstreamId: `up_${LLM_UUID}` }],
    ["createdBy", { createdBy: USER_ID }],
  ])("returns 400 VF_VALIDATION_FAILED for an unknown field (%s)", async (_n, extra) => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), { toolScope: "all", ...extra });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.grants).toHaveLength(0);
  });

  it.each([
    ["a missing tool scope", {}],
    ["an unknown tool scope", { toolScope: "some" }],
    ["tool names that are not an array", { toolScope: "listed", allowedToolNames: "search" }],
    ["a tool name that is not a string", { toolScope: "listed", allowedToolNames: [1] }],
    [
      "a tool name over 128 characters",
      { toolScope: "listed", allowedToolNames: ["t".repeat(129)] },
    ],
    [
      "more than 200 tool names",
      {
        toolScope: "listed",
        allowedToolNames: Array.from({ length: 201 }, (_unused, index) => `tool_${String(index)}`),
      },
    ],
    ["models that are not an array", { toolScope: "all", allowedModels: "gpt-4o" }],
    ["null tool names", { toolScope: "all", allowedToolNames: null }],
    ["null models", { toolScope: "all", allowedModels: null }],
    ["an output cap that is a string", { toolScope: "all", maxOutputTokens: "100" }],
    ["an output cap that is a fraction", { toolScope: "all", maxOutputTokens: 1.5 }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and stores nothing", async (_n, body) => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), body);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for the listed scope without tool names", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), { toolScope: "listed" });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for the all scope with tool names", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), {
      toolScope: "all",
      allowedToolNames: ["search"],
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for a tool name with a bad pattern", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), {
      toolScope: "listed",
      allowedToolNames: ["bad name!"],
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for an output cap on an MCP upstream", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), { toolScope: "all", maxOutputTokens: 1000 });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for the listed scope on an LLM provider", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream({ id: LLM_UUID, kind: GrantableUpstreamKinds.LLM_PROVIDER, name: "openai-main" });

    const response = await put(grantPath(agentId, `up_${LLM_UUID}`), {
      toolScope: "listed",
      allowedToolNames: ["search"],
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.grants).toHaveLength(0);
  });

  it("returns 409 VF_CONFLICT for an archived agent and stores nothing", async () => {
    const { put, grantRole, seedAgent, seedUpstream, archive, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    await archive(agentId);

    const response = await put(grantPath(agentId), { toolScope: "all" });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.grants).toHaveLength(0);
  });

  it("sets an all-tools grant and answers 200 with the grant fields only", async () => {
    const { put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await put(grantPath(agentId), { toolScope: "all" });

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Grant set.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(GRANT_KEYS);
    expect(data).toMatchObject({
      upstreamId: `up_${UPSTREAM_UUID}`,
      upstreamName: "github-mcp",
      toolScope: "all",
      allowedToolNames: [],
      allowedModels: [],
      maxOutputTokens: null,
      createdAt: "2026-12-20T10:00:00.000Z",
      updatedAt: "2026-12-20T10:00:00.000Z",
    });
    expect(store.grants).toHaveLength(1);
  });

  it("returns 400 VF_VALIDATION_FAILED with rule unknown_tool for a tool the upstream does not have", async () => {
    const { put, grantRole, seedAgent, seedUpstream, seedTools, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    seedTools("search");

    const response = await put(grantPath(agentId), {
      toolScope: "listed",
      allowedToolNames: ["search", "read_file"],
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(errorOf(response)["details"]).toStrictEqual([
      { field: "allowedToolNames", rule: "unknown_tool" },
    ]);
    expect(response.body).not.toContain("read_file");
    expect(store.grants).toHaveLength(0);
  });

  it("sets a listed grant with tool names", async () => {
    const { put, grantRole, seedAgent, seedUpstream, seedTools } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    seedTools("search", "read_file");

    const response = await put(grantPath(agentId), {
      toolScope: "listed",
      allowedToolNames: ["search", "read_file"],
    });

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)).toMatchObject({
      toolScope: "listed",
      allowedToolNames: ["search", "read_file"],
    });
  });

  it("sets a grant on an LLM provider with an output cap, and accepts null", async () => {
    const { put, grantRole, seedAgent, seedUpstream } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream({ id: LLM_UUID, kind: GrantableUpstreamKinds.LLM_PROVIDER, name: "openai-main" });

    const capped = await put(grantPath(agentId, `up_${LLM_UUID}`), {
      toolScope: "all",
      maxOutputTokens: 4096,
    });
    const cleared = await put(grantPath(agentId, `up_${LLM_UUID}`), {
      toolScope: "all",
      maxOutputTokens: null,
    });

    expect(dataOf(capped)["maxOutputTokens"]).toBe(4096);
    expect(dataOf(cleared)["maxOutputTokens"]).toBeNull();
  });

  it("replaces an existing grant instead of adding a second one", async () => {
    const { put, grantRole, seedAgent, seedUpstream, seedTools, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    seedTools("search");
    await put(grantPath(agentId), { toolScope: "all" });

    const response = await put(grantPath(agentId), {
      toolScope: "listed",
      allowedToolNames: ["search"],
    });

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)["toolScope"]).toBe("listed");
    expect(store.grants).toHaveLength(1);
  });
});

describe("DELETE /workspaces/:ws/agents/:agentId/grants/:upstreamId", () => {
  it("returns 401 without a bearer token", async () => {
    const { del, put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    await put(grantPath(agentId), { toolScope: "all" });

    const response = await del(grantPath(agentId), {});

    expect(response.statusCode).toBe(401);
    expect(store.grants).toHaveLength(1);
  });

  it.each(["viewer", "approver"] as const)(
    "returns 403 VF_FORBIDDEN for an %s, and removes nothing",
    async (role) => {
      const { del, grantRole, seedAgent, seedUpstream, seedGrant, store } = await setup();
      grantRole(role);
      const agentId = await seedAgent();
      seedUpstream();
      await seedGrant(agentId);

      const response = await del(grantPath(agentId));

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(store.grants).toHaveLength(1);
    },
  );

  it.each([
    ["a bare UUID", UPSTREAM_UUID],
    ["an agt_ id", `agt_${UPSTREAM_UUID}`],
    ["a short id", "up_123"],
  ])("returns 404 for a malformed upstream id (%s) without echoing it", async (_n, id) => {
    const { del, grantRole, seedAgent } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();

    const response = await del(grantPath(agentId, id));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(response.body).not.toContain(id);
  });

  it("returns the same 404 for an agent of another workspace and removes nothing", async () => {
    const { del, grantRole, seedAgent } = await setup();
    grantRole("admin");
    const foreign = await seedAgent("support-bot", OTHER_WS);

    const response = await del(grantPath(foreign));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns 404 VF_NOT_FOUND when the agent has no grant for that upstream", async () => {
    const { del, grantRole, seedAgent, seedUpstream } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();

    const response = await del(grantPath(agentId));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns 409 VF_CONFLICT for an archived agent and keeps its grants", async () => {
    const { del, put, grantRole, seedAgent, seedUpstream, archive, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    await put(grantPath(agentId), { toolScope: "all" });
    await archive(agentId);

    const response = await del(grantPath(agentId));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.grants).toHaveLength(1);
  });

  it("removes the grant and answers 200 with only a status and message", async () => {
    const { del, put, grantRole, seedAgent, seedUpstream, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    await put(grantPath(agentId), { toolScope: "all" });

    const response = await del(grantPath(agentId));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ statusCode: 200, message: "Grant removed." });
    expect(store.grants).toHaveLength(0);
  });

  it("answers 404 when the same grant is removed twice", async () => {
    const { del, put, grantRole, seedAgent, seedUpstream } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    seedUpstream();
    await put(grantPath(agentId), { toolScope: "all" });
    await del(grantPath(agentId));

    const response = await del(grantPath(agentId));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });
});
