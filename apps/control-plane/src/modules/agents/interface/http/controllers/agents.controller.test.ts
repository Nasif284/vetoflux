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
import { ARCHIVE_AGENT } from "../../../application/ports/use-cases/archive-agent.use-case.port.ts";
import type { ICreateAgentInput } from "../../../application/ports/use-cases/create-agent.use-case.port.ts";
import { CREATE_AGENT } from "../../../application/ports/use-cases/create-agent.use-case.port.ts";
import { GET_AGENT } from "../../../application/ports/use-cases/get-agent.use-case.port.ts";
import { LIST_AGENTS } from "../../../application/ports/use-cases/list-agents.use-case.port.ts";
import { UPDATE_AGENT } from "../../../application/ports/use-cases/update-agent.use-case.port.ts";
import { ArchiveAgentUseCase } from "../../../application/use-cases/archive-agent.use-case.ts";
import { CreateAgentUseCase } from "../../../application/use-cases/create-agent.use-case.ts";
import { GetAgentUseCase } from "../../../application/use-cases/get-agent.use-case.ts";
import { ListAgentsUseCase } from "../../../application/use-cases/list-agents.use-case.ts";
import { SetAgentGrantUseCase } from "../../../application/use-cases/set-agent-grant.use-case.ts";
import { UpdateAgentUseCase } from "../../../application/use-cases/update-agent.use-case.ts";
import { AgentEnvironments } from "../../../domain/enums/agent-environment.enum.ts";
import { GrantableUpstreamKinds } from "../../../domain/enums/grantable-upstream-kind.enum.ts";
import { ToolScopes } from "../../../domain/enums/tool-scope.enum.ts";
import { AgentsController } from "./agents.controller.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;
const UPSTREAM_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";

const AGENT_KEYS = [
  "archivedAt",
  "createdAt",
  "dailyBudgetMicros",
  "description",
  "environment",
  "id",
  "loopWindowSeconds",
  "maxCallsPerDay",
  "maxCallsPerMinute",
  "maxIdenticalCalls",
  "name",
  "sessionBudgetMicros",
  "status",
  "updatedAt",
  "version",
];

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

function itemsOf(response: LightMyRequestResponse): Record<string, unknown>[] {
  const items = bodyOf(response)["data"];
  if (!Array.isArray(items)) {
    throw new Error("expected items to be an array");
  }
  return items.map(asRecord);
}

function metaOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(bodyOf(response)["meta"]);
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

function wsPath(n: number): string {
  return `/workspaces/ws_${workspaceUuid(n)}/agents`;
}

function agentPath(id: string, n = WS): string {
  return `${wsPath(n)}/${id}`;
}

function publicId(uuid: string): string {
  return `agt_${uuid}`;
}

function agentBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: "support-bot", environment: "production", ...overrides };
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

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [AgentsController],
    providers: [
      { provide: CREATE_AGENT, useValue: createAgent },
      { provide: LIST_AGENTS, useValue: new ListAgentsUseCase({ transaction }) },
      { provide: GET_AGENT, useValue: new GetAgentUseCase({ transaction }) },
      { provide: UPDATE_AGENT, useValue: new UpdateAgentUseCase({ transaction, clock }) },
      { provide: ARCHIVE_AGENT, useValue: new ArchiveAgentUseCase({ transaction, clock }) },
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

  async function seed(overrides: Partial<ICreateAgentInput> = {}, ws = WS) {
    return createAgent.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(ws)),
      userId: UserId.create(USER_ID),
      ip: null,
      name: "support-bot",
      description: "Answers tickets",
      environment: AgentEnvironments.PRODUCTION,
      ...overrides,
    });
  }

  async function seedGrant(agentId: string, ws = WS): Promise<void> {
    store.upstreams.push({
      workspaceId: workspaceUuid(ws),
      id: UPSTREAM_UUID,
      kind: GrantableUpstreamKinds.MCP_REMOTE,
      name: "github-mcp",
      archived: false,
    });
    await setGrant.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(ws)),
      userId: UserId.create(USER_ID),
      ip: null,
      agentId,
      upstreamId: UPSTREAM_UUID,
      toolScope: ToolScopes.ALL,
    });
  }

  return {
    nest: created,
    store,
    grant,
    grantRole,
    seed,
    seedGrant,
    get: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url, headers }),
    post: (
      url: string,
      payload: Record<string, unknown>,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> => created.inject({ method: "POST", url, headers, payload }),
    patch: (
      url: string,
      payload: Record<string, unknown>,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> =>
      created.inject({ method: "PATCH", url, headers, payload }),
    del: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "DELETE", url, headers }),
  };
}

describe("POST /workspaces/:ws/agents", () => {
  it("returns 401 without a bearer token", async () => {
    const { post, store } = await setup();

    const response = await post(wsPath(WS), agentBody(), {});

    expect(response.statusCode).toBe(401);
    expect(store.isEmpty()).toBe(true);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { post } = await setup();

    const response = await post("/workspaces/ws_123/agents", agentBody());

    expect(response.statusCode).toBe(404);
  });

  it.each(["viewer", "approver"] as const)(
    "returns 403 VF_FORBIDDEN for an %s, and stores nothing",
    async (role) => {
      const { post, grantRole, store } = await setup();
      grantRole(role);

      const response = await post(wsPath(WS), agentBody());

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(store.isEmpty()).toBe(true);
    },
  );

  it.each([
    ["workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["status", { status: "paused" }],
    ["createdBy", { createdBy: USER_ID }],
    ["version", { version: 5 }],
    ["archivedAt", { archivedAt: "2026-12-20T10:00:00.000Z" }],
    ["id", { id: "agt_0193a5e0-0000-7000-8000-000000000099" }],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an unknown field (%s) and stores nothing",
    async (_n, extra) => {
      const { post, grantRole, store } = await setup();
      grantRole("admin");

      const response = await post(wsPath(WS), agentBody(extra));

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.isEmpty()).toBe(true);
    },
  );

  it.each([
    ["a missing name", { name: undefined }],
    ["a missing environment", { environment: undefined }],
    ["an unknown environment", { environment: "qa" }],
    ["a name that is not a string", { name: 5 }],
    ["a name over 50 characters", { name: "a".repeat(51) }],
    ["a description that is not a string", { description: 5 }],
    ["a description over 1000 characters", { description: "d".repeat(1001) }],
    ["a null description", { description: null }],
    ["a null limit that has a default", { maxCallsPerMinute: null }],
    ["a limit that is a string", { maxCallsPerMinute: "60" }],
    ["a limit that is a fraction", { maxIdenticalCalls: 1.5 }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and stores nothing", async (_n, overrides) => {
    const { post, grantRole, store } = await setup();
    grantRole("admin");

    const response = await post(wsPath(WS), agentBody(overrides));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.isEmpty()).toBe(true);
  });

  it.each([
    ["a name with upper-case letters", { name: "Support-Bot" }],
    ["a name with a space", { name: "support bot" }],
    ["a one-character name", { name: "a" }],
    ["a description over 500 characters", { description: "d".repeat(501) }],
    ["a zero calls-per-minute limit", { maxCallsPerMinute: 0 }],
    ["a negative daily budget", { dailyBudgetMicros: -1 }],
  ])("returns 400 VF_VALIDATION_FAILED from the domain for %s", async (_n, overrides) => {
    const { post, grantRole, store } = await setup();
    grantRole("admin");

    const response = await post(wsPath(WS), agentBody(overrides));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.isEmpty()).toBe(true);
  });

  it("returns 409 VF_CONFLICT when the name is taken in this workspace", async () => {
    const { post, grantRole, seed, store } = await setup();
    grantRole("admin");
    await seed();

    const response = await post(wsPath(WS), agentBody());

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.agents.size).toBe(1);
  });

  it("accepts a name that another workspace already uses", async () => {
    const { post, grantRole, seed } = await setup();
    grantRole("admin");
    await seed({}, OTHER_WS);

    const response = await post(wsPath(WS), agentBody());

    expect(response.statusCode).toBe(201);
  });

  it("creates an agent with defaults and answers 201 with the public fields only", async () => {
    const { post, grantRole, store } = await setup();
    grantRole("admin");

    const response = await post(wsPath(WS), agentBody());

    expect(response.statusCode).toBe(201);
    expect(bodyOf(response)["message"]).toBe("Agent created.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(AGENT_KEYS);
    expect(data).toMatchObject({
      id: publicId("0193a5e0-0000-7000-8000-000000000001"),
      name: "support-bot",
      environment: "production",
      status: "active",
      archivedAt: null,
      createdAt: "2026-12-20T10:00:00.000Z",
      updatedAt: "2026-12-20T10:00:00.000Z",
      version: 1,
    });
    expect(store.agents.size).toBe(1);
  });

  it("creates an agent with every field given, and accepts null for the nullable limits", async () => {
    const { post, grantRole } = await setup();
    grantRole("admin");

    const response = await post(
      wsPath(WS),
      agentBody({
        description: "Answers tickets",
        environment: "staging",
        dailyBudgetMicros: 5_000_000,
        sessionBudgetMicros: null,
        maxIdenticalCalls: 4,
        loopWindowSeconds: 90,
        maxCallsPerMinute: 30,
        maxCallsPerDay: null,
      }),
    );

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({
      description: "Answers tickets",
      environment: "staging",
      dailyBudgetMicros: 5_000_000,
      sessionBudgetMicros: null,
      maxIdenticalCalls: 4,
      loopWindowSeconds: 90,
      maxCallsPerMinute: 30,
      maxCallsPerDay: null,
    });
  });
});

describe("GET /workspaces/:ws/agents", () => {
  it("returns 401 without a bearer token", async () => {
    const { get } = await setup();

    const response = await get(wsPath(WS), {});

    expect(response.statusCode).toBe(401);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { get } = await setup();

    const response = await get("/workspaces/ws_123/agents");

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller without the read grant", async () => {
    const { get } = await setup();

    const response = await get(wsPath(WS));

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
  });

  it.each([["0"], ["101"], ["abc"], ["1.5"]])(
    "returns 400 VF_VALIDATION_FAILED for limit=%s",
    async (limit) => {
      const { get, grantRole } = await setup();
      grantRole("viewer");

      const response = await get(`${wsPath(WS)}?limit=${limit}`);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );

  it.each([
    ["zero", "0"],
    ["not digits", "abc"],
    ["above 10000", "10001"],
  ])("returns 400 VF_VALIDATION_FAILED for a page that is %s", async (_n, page) => {
    const { get, grantRole } = await setup();
    grantRole("viewer");

    const response = await get(`${wsPath(WS)}?page=${page}`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it.each([["deleted"], ["ACTIVE"], ["all"]])(
    "returns 400 VF_VALIDATION_FAILED for status=%s",
    async (status) => {
      const { get, grantRole } = await setup();
      grantRole("viewer");

      const response = await get(`${wsPath(WS)}?status=${status}`);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );

  it("returns 400 VF_VALIDATION_FAILED for an unknown query parameter", async () => {
    const { get, grantRole } = await setup();
    grantRole("viewer");

    const response = await get(`${wsPath(WS)}?kind=mcp_remote`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("lets a viewer list only this workspace's agents, with the public fields", async () => {
    const { get, grantRole, seed } = await setup();
    grantRole("viewer");
    const first = await seed({ name: "support-bot" });
    await seed({ name: "other-workspace-agent" }, OTHER_WS);

    const response = await get(wsPath(WS));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Agents retrieved.");
    const items = itemsOf(response);
    expect(items.map((item) => item["id"])).toEqual([publicId(first.id)]);
    expect(keysOf(items[0] ?? {})).toEqual(AGENT_KEYS);
    expect(metaOf(response)).toEqual({ page: 1, limit: 50, totalItems: 1, totalPages: 1 });
  });

  it("excludes archived agents by default and lists them with status=archived", async () => {
    const { get, del, grantRole, seed } = await setup();
    grantRole("admin");
    const kept = await seed({ name: "kept-one" });
    const archived = await seed({ name: "archived-one" });
    await del(agentPath(publicId(archived.id)));

    const byDefault = await get(wsPath(WS));
    const onlyArchived = await get(`${wsPath(WS)}?status=archived`);

    expect(itemsOf(byDefault).map((item) => item["id"])).toEqual([publicId(kept.id)]);
    expect(itemsOf(onlyArchived).map((item) => item["id"])).toEqual([publicId(archived.id)]);
    expect(itemsOf(onlyArchived)[0]?.["archivedAt"]).toBe("2026-12-20T10:00:00.000Z");
  });

  it("filters by status=paused", async () => {
    const { get, patch, grantRole, seed } = await setup();
    grantRole("admin");
    await seed({ name: "running-one" });
    const paused = await seed({ name: "paused-one" });
    await patch(agentPath(publicId(paused.id)), { version: 1, status: "paused" });

    const response = await get(`${wsPath(WS)}?status=paused`);

    expect(itemsOf(response).map((item) => item["id"])).toEqual([publicId(paused.id)]);
  });

  it("pages with page numbers: meta gives the page, the limit and the totals", async () => {
    const { get, grantRole, seed } = await setup();
    grantRole("viewer");
    const first = await seed({ name: "first-one" });
    const second = await seed({ name: "second-one" });

    const page1 = await get(`${wsPath(WS)}?limit=1`);

    expect(itemsOf(page1).map((item) => item["id"])).toEqual([publicId(first.id)]);
    expect(metaOf(page1)).toEqual({ page: 1, limit: 1, totalItems: 2, totalPages: 2 });

    const page2 = await get(`${wsPath(WS)}?limit=1&page=2`);

    expect(itemsOf(page2).map((item) => item["id"])).toEqual([publicId(second.id)]);
    expect(metaOf(page2)).toEqual({ page: 2, limit: 1, totalItems: 2, totalPages: 2 });
  });
});

describe("GET /workspaces/:ws/agents/:agentId", () => {
  it("returns 401 without a bearer token", async () => {
    const { get, seed } = await setup();
    const agent = await seed();

    const response = await get(agentPath(publicId(agent.id)), {});

    expect(response.statusCode).toBe(401);
  });

  it("returns 403 for a caller without the read grant", async () => {
    const { get, seed } = await setup();
    const agent = await seed();

    const response = await get(agentPath(publicId(agent.id)));

    expect(response.statusCode).toBe(403);
  });

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an up_ id", "up_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "agt_123"],
    ["an upper-case UUID", "agt_0193A5E0-0000-7000-8000-000000000001"],
  ])("returns 404 for a malformed agent id (%s) without echoing it", async (_n, id) => {
    const { get, grantRole, seed } = await setup();
    grantRole("viewer");
    await seed();

    const response = await get(agentPath(id));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(response.body).not.toContain(id);
  });

  it("returns 404 VF_NOT_FOUND for an unknown agent", async () => {
    const { get, grantRole } = await setup();
    grantRole("viewer");

    const response = await get(agentPath(publicId("0193a5e0-0000-7000-8000-0000000000ff")));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns the same 404 for an agent of another workspace", async () => {
    const { get, grantRole, seed } = await setup();
    grantRole("viewer");
    const foreign = await seed({}, OTHER_WS);

    const response = await get(agentPath(publicId(foreign.id)));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("lets a viewer read an agent with an empty grants list", async () => {
    const { get, grantRole, seed } = await setup();
    grantRole("viewer");
    const agent = await seed();

    const response = await get(agentPath(publicId(agent.id)));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Agent retrieved.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual([...AGENT_KEYS, "grants"].sort());
    expect(data["id"]).toBe(publicId(agent.id));
    expect(data["grants"]).toEqual([]);
  });

  it("returns the agent's grants with up_ ids and the grant fields only", async () => {
    const { get, grantRole, seed, seedGrant } = await setup();
    grantRole("viewer");
    const agent = await seed();
    await seedGrant(agent.id);

    const response = await get(agentPath(publicId(agent.id)));

    const grants = dataOf(response)["grants"];
    expect(Array.isArray(grants)).toBe(true);
    const first = asRecord((grants as unknown[])[0]);
    expect(keysOf(first)).toEqual(GRANT_KEYS);
    expect(first["upstreamId"]).toBe(`up_${UPSTREAM_UUID}`);
    expect(first["upstreamName"]).toBe("github-mcp");
  });

  it("returns an archived agent", async () => {
    const { get, del, grantRole, seed } = await setup();
    grantRole("admin");
    const agent = await seed();
    await del(agentPath(publicId(agent.id)));

    const response = await get(agentPath(publicId(agent.id)));

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)["archivedAt"]).toBe("2026-12-20T10:00:00.000Z");
  });
});

describe("PATCH /workspaces/:ws/agents/:agentId", () => {
  it("returns 401 without a bearer token", async () => {
    const { patch, seed, store } = await setup();
    const agent = await seed();

    const response = await patch(agentPath(publicId(agent.id)), { version: 1 }, {});

    expect(response.statusCode).toBe(401);
    expect(store.agents.get(agent.id)?.version).toBe(1);
  });

  it.each(["viewer", "approver"] as const)(
    "returns 403 VF_FORBIDDEN for an %s, and changes nothing",
    async (role) => {
      const { patch, grantRole, seed, store } = await setup();
      grantRole(role);
      const agent = await seed();

      const response = await patch(agentPath(publicId(agent.id)), {
        version: 1,
        status: "paused",
      });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(store.agents.get(agent.id)?.status).toBe("active");
      expect(store.agents.get(agent.id)?.version).toBe(1);
    },
  );

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["a key_ id", "key_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "agt_123"],
  ])("returns 404 for a malformed agent id (%s)", async (_n, id) => {
    const { patch, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await patch(agentPath(id), { version: 1, status: "paused" });

    expect(response.statusCode).toBe(404);
    expect(store.agents.get(agent.id)?.version).toBe(1);
  });

  it("returns the same 404 for an agent of another workspace and changes nothing", async () => {
    const { patch, grantRole, seed, store } = await setup();
    grantRole("admin");
    const foreign = await seed({}, OTHER_WS);

    const response = await patch(agentPath(publicId(foreign.id)), {
      version: 1,
      status: "paused",
    });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.agents.get(foreign.id)?.status).toBe("active");
  });

  it.each([
    ["a name (names never change)", { name: "renamed-bot" }],
    ["a workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["an archivedAt", { archivedAt: "2026-12-20T10:00:00.000Z" }],
    ["a createdBy", { createdBy: USER_ID }],
    ["a null description", { description: null }],
    ["a null environment", { environment: null }],
    ["a null status", { status: null }],
    ["a null limit that has a default", { maxIdenticalCalls: null }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and changes nothing", async (_n, extra) => {
    const { patch, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await patch(agentPath(publicId(agent.id)), { version: 1, ...extra });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.agents.get(agent.id)?.version).toBe(1);
  });

  it.each([
    ["a missing version", { status: "paused" }],
    ["a version that is a string", { version: "1", status: "paused" }],
    ["archived as a status", { version: 1, status: "archived" }],
    ["an unknown status", { version: 1, status: "stopped" }],
    ["an unknown environment", { version: 1, environment: "qa" }],
    ["a description over 1000 characters", { version: 1, description: "d".repeat(1001) }],
    ["a limit that is a string", { version: 1, maxCallsPerDay: "10" }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and changes nothing", async (_n, body) => {
    const { patch, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await patch(agentPath(publicId(agent.id)), body);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.agents.get(agent.id)?.version).toBe(1);
  });

  it("returns 400 VF_VALIDATION_FAILED from the domain for an out-of-range limit", async () => {
    const { patch, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await patch(agentPath(publicId(agent.id)), {
      version: 1,
      maxCallsPerMinute: 0,
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.agents.get(agent.id)?.version).toBe(1);
  });

  it("returns 409 VF_VERSION_CONFLICT for a stale version and changes nothing", async () => {
    const { patch, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await patch(agentPath(publicId(agent.id)), { version: 7, status: "paused" });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_VERSION_CONFLICT");
    expect(store.agents.get(agent.id)?.status).toBe("active");
  });

  it("returns 409 VF_CONFLICT for an archived agent", async () => {
    const { patch, del, grantRole, seed } = await setup();
    grantRole("admin");
    const agent = await seed();
    await del(agentPath(publicId(agent.id)));

    const response = await patch(agentPath(publicId(agent.id)), { version: 2, status: "paused" });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
  });

  it("pauses the agent and answers 200 with the new version", async () => {
    const { patch, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await patch(agentPath(publicId(agent.id)), { version: 1, status: "paused" });

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Agent updated.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(AGENT_KEYS);
    expect(data).toMatchObject({ id: publicId(agent.id), status: "paused", version: 2 });
    expect(store.agents.get(agent.id)?.status).toBe("paused");
  });

  it("changes description, environment and limits, and clears a budget with null", async () => {
    const { patch, grantRole, seed } = await setup();
    grantRole("admin");
    const agent = await seed({ dailyBudgetMicros: 5_000_000 });

    const response = await patch(agentPath(publicId(agent.id)), {
      version: 1,
      description: "New text",
      environment: "staging",
      maxCallsPerMinute: 10,
      dailyBudgetMicros: null,
    });

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)).toMatchObject({
      name: "support-bot",
      description: "New text",
      environment: "staging",
      maxCallsPerMinute: 10,
      dailyBudgetMicros: null,
      version: 2,
    });
  });
});

describe("DELETE /workspaces/:ws/agents/:agentId", () => {
  it("returns 401 without a bearer token", async () => {
    const { del, seed, store } = await setup();
    const agent = await seed();

    const response = await del(agentPath(publicId(agent.id)), {});

    expect(response.statusCode).toBe(401);
    expect(store.agents.get(agent.id)?.isArchived()).toBe(false);
  });

  it.each(["viewer", "approver"] as const)(
    "returns 403 VF_FORBIDDEN for an %s, and archives nothing",
    async (role) => {
      const { del, grantRole, seed, store } = await setup();
      grantRole(role);
      const agent = await seed();

      const response = await del(agentPath(publicId(agent.id)));

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(store.agents.get(agent.id)?.isArchived()).toBe(false);
    },
  );

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an up_ id", "up_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "agt_123"],
  ])("returns 404 for a malformed agent id (%s)", async (_n, id) => {
    const { del, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await del(agentPath(id));

    expect(response.statusCode).toBe(404);
    expect(store.agents.get(agent.id)?.isArchived()).toBe(false);
  });

  it("returns the same 404 for an agent of another workspace and archives nothing", async () => {
    const { del, grantRole, seed, store } = await setup();
    grantRole("admin");
    const foreign = await seed({}, OTHER_WS);

    const response = await del(agentPath(publicId(foreign.id)));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.agents.get(foreign.id)?.isArchived()).toBe(false);
  });

  it("returns 409 VF_CONFLICT when the agent is already archived", async () => {
    const { del, grantRole, seed } = await setup();
    grantRole("admin");
    const agent = await seed();
    await del(agentPath(publicId(agent.id)));

    const response = await del(agentPath(publicId(agent.id)));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
  });

  it("archives the agent and answers 200 with the archived agent", async () => {
    const { del, grantRole, seed, store } = await setup();
    grantRole("admin");
    const agent = await seed();

    const response = await del(agentPath(publicId(agent.id)));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Agent archived.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(AGENT_KEYS);
    expect(data).toMatchObject({
      id: publicId(agent.id),
      name: "support-bot",
      archivedAt: "2026-12-20T10:00:00.000Z",
      version: 2,
    });
    expect(store.agents.get(agent.id)?.isArchived()).toBe(true);
  });

  it("frees the name for a new agent after archiving", async () => {
    const { del, post, grantRole, seed } = await setup();
    grantRole("admin");
    const agent = await seed();
    await del(agentPath(publicId(agent.id)));

    const response = await post(wsPath(WS), agentBody());

    expect(response.statusCode).toBe(201);
  });
});
