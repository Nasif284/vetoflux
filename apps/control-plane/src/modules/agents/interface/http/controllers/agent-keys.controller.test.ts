import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { FakeAgentKeyHasher } from "../../../../../../test/fakes/agents/services/fake-agent-key-hasher.ts";
import { FixedAgentKeySecretGenerator } from "../../../../../../test/fakes/agents/services/fixed-agent-key-secret-generator.ts";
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
import {
  CREATE_AGENT_KEY,
  type ICreateAgentKeyInput,
} from "../../../application/ports/use-cases/create-agent-key.use-case.port.ts";
import { LIST_AGENT_KEYS } from "../../../application/ports/use-cases/list-agent-keys.use-case.port.ts";
import { REVOKE_AGENT_KEY } from "../../../application/ports/use-cases/revoke-agent-key.use-case.port.ts";
import { ArchiveAgentUseCase } from "../../../application/use-cases/archive-agent.use-case.ts";
import { CreateAgentKeyUseCase } from "../../../application/use-cases/create-agent-key.use-case.ts";
import { CreateAgentUseCase } from "../../../application/use-cases/create-agent.use-case.ts";
import { ListAgentKeysUseCase } from "../../../application/use-cases/list-agent-keys.use-case.ts";
import { RevokeAgentKeyUseCase } from "../../../application/use-cases/revoke-agent-key.use-case.ts";
import { AgentEnvironments } from "../../../domain/enums/agent-environment.enum.ts";
import { AgentKeyModes } from "../../../domain/enums/agent-key-mode.enum.ts";
import { AgentKeysController } from "./agent-keys.controller.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;

const KEY_KEYS = [
  "agentId",
  "createdAt",
  "expiresAt",
  "id",
  "keyPrefix",
  "lastUsedAt",
  "mode",
  "revokeReason",
  "revokedAt",
  "state",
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
  return `/workspaces/ws_${workspaceUuid(n)}`;
}

function keysPath(agentUuid: string, n = WS): string {
  return `${wsPath(n)}/agents/agt_${agentUuid}/keys`;
}

function revokePath(keyId: string, n = WS): string {
  return `${wsPath(n)}/keys/${keyId}/revoke`;
}

function publicKeyId(uuid: string): string {
  return `key_${uuid}`;
}

function inDays(days: number): string {
  return new Date(T0.getTime() + days * DAY_MS).toISOString();
}

async function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const generator = new FixedAgentKeySecretGenerator();
  const hasher = new FakeAgentKeyHasher();
  const grants: { userId: string; workspaceId: string; action: string }[] = [];
  const authorizer = new FakeWorkspaceAuthorizer(["read", "manage_agents"], grants);
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const archiveAgent = new ArchiveAgentUseCase({ transaction, clock });
  const createKey = new CreateAgentKeyUseCase({ transaction, generator, hasher, ids, clock });

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [AgentKeysController],
    providers: [
      { provide: CREATE_AGENT_KEY, useValue: createKey },
      { provide: LIST_AGENT_KEYS, useValue: new ListAgentKeysUseCase({ transaction, clock }) },
      { provide: REVOKE_AGENT_KEY, useValue: new RevokeAgentKeyUseCase({ transaction, clock }) },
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

  async function seedKey(agentId: string, overrides: Partial<ICreateAgentKeyInput> = {}, ws = WS) {
    return createKey.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(ws)),
      userId: UserId.create(USER_ID),
      ip: null,
      agentId,
      ...overrides,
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
    generator,
    hasher,
    grant,
    grantRole,
    seedAgent,
    seedKey,
    archive,
    get: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url, headers }),
    post: (
      url: string,
      payload: Record<string, unknown> | undefined,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> => created.inject({ method: "POST", url, headers, payload }),
  };
}

function hashTexts(secret: string): string[] {
  const bytes = Buffer.from(FakeAgentKeyHasher.expected(secret));
  return [bytes.toString("hex"), bytes.toString("base64"), bytes.toString("base64url")];
}

function expectNoSecretOrHash(response: LightMyRequestResponse, issued: readonly string[]): void {
  expect(response.body).not.toContain('"secret"');
  expect(response.body.toLowerCase()).not.toContain("hash");
  for (const random of issued) {
    expect(response.body).not.toContain(random);
    for (const text of hashTexts(`vf_live_${random}`)) {
      expect(response.body).not.toContain(text);
    }
  }
}

describe("POST /workspaces/:ws/agents/:agentId/keys", () => {
  it("returns 401 without a bearer token", async () => {
    const { post, seedAgent, store } = await setup();
    const agentId = await seedAgent();

    const response = await post(keysPath(agentId), {}, {});

    expect(response.statusCode).toBe(401);
    expect(store.keys).toHaveLength(0);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { post, seedAgent } = await setup();
    const agentId = await seedAgent();

    const response = await post(`/workspaces/ws_123/agents/agt_${agentId}/keys`, {});

    expect(response.statusCode).toBe(404);
  });

  it.each(["viewer", "approver"] as const)(
    "returns 403 VF_FORBIDDEN for an %s, and issues no key",
    async (role) => {
      const { post, grantRole, seedAgent, store, generator } = await setup();
      grantRole(role);
      const agentId = await seedAgent();

      const response = await post(keysPath(agentId), {});

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(store.keys).toHaveLength(0);
      expect(generator.issued).toHaveLength(0);
    },
  );

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an up_ id", "up_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "agt_123"],
  ])("returns 404 for a malformed agent id (%s) without echoing it", async (_n, id) => {
    const { post, grantRole, store } = await setup();
    grantRole("admin");

    const response = await post(`${wsPath(WS)}/agents/${id}/keys`, {});

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(response.body).not.toContain(id);
    expect(store.keys).toHaveLength(0);
  });

  it("returns the same 404 for an agent of another workspace and issues no key", async () => {
    const { post, grantRole, seedAgent, store } = await setup();
    grantRole("admin");
    const foreign = await seedAgent("support-bot", OTHER_WS);

    const response = await post(keysPath(foreign), {});

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.keys).toHaveLength(0);
  });

  it.each([
    ["secret", { secret: "vf_live_attacker-chosen" }],
    ["keyHash", { keyHash: "00" }],
    ["keyPrefix", { keyPrefix: "vf_live_abcd" }],
    ["workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["agentId", { agentId: "agt_0193a5e0-0000-7000-8000-000000000099" }],
  ])("returns 400 VF_VALIDATION_FAILED for an unknown field (%s)", async (_n, extra) => {
    const { post, grantRole, seedAgent, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();

    const response = await post(keysPath(agentId), extra);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain("attacker-chosen");
    expect(store.keys).toHaveLength(0);
  });

  it.each([
    ["an unknown mode", { mode: "staging" }],
    ["a mode that is not a string", { mode: 1 }],
    ["an expiry that is not a string", { expiresAt: 1_800_000_000 }],
    ["an expiry that is not a date", { expiresAt: "tomorrow" }],
    ["an expiry that is an empty string", { expiresAt: "" }],
    ["an expiry that is only a date", { expiresAt: "2027-01-01" }],
    ["a null mode", { mode: null }],
    ["a null expiry", { expiresAt: null }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and issues no key", async (_n, body) => {
    const { post, grantRole, seedAgent, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();

    const response = await post(keysPath(agentId), body);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.keys).toHaveLength(0);
  });

  it.each([
    ["in the past", new Date(T0.getTime() - DAY_MS).toISOString()],
    ["now", T0.toISOString()],
    ["more than 365 days ahead", inDays(366)],
    ["with a leap second, which is not a real time", "2026-12-31T23:59:60Z"],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an expiry %s and issues no key",
    async (_n, expiresAt) => {
      const { post, grantRole, seedAgent, store } = await setup();
      grantRole("admin");
      const agentId = await seedAgent();

      const response = await post(keysPath(agentId), { expiresAt });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.keys).toHaveLength(0);
    },
  );

  it("returns 409 VF_KEY_LIMIT for a third active key and issues no key", async () => {
    const { post, grantRole, seedAgent, seedKey, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    await seedKey(agentId);
    await seedKey(agentId);

    const response = await post(keysPath(agentId), {});

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_KEY_LIMIT");
    expect(store.keys).toHaveLength(2);
  });

  it("returns 409 VF_CONFLICT for an archived agent and issues no key", async () => {
    const { post, grantRole, seedAgent, archive, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    await archive(agentId);

    const response = await post(keysPath(agentId), {});

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.keys).toHaveLength(0);
  });

  it("issues a live key and answers 201 with the secret once and the public fields", async () => {
    const { post, grantRole, seedAgent, generator, store } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();

    const response = await post(keysPath(agentId), {});

    expect(response.statusCode).toBe(201);
    expect(bodyOf(response)["message"]).toBe("Key created.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual([...KEY_KEYS, "secret"].sort());
    expect(data["secret"]).toBe(`vf_live_${generator.issued[0] ?? ""}`);
    expect(data).toMatchObject({
      agentId: `agt_${agentId}`,
      mode: "live",
      keyPrefix: `vf_live_${(generator.issued[0] ?? "").slice(0, 4)}`,
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
      revokeReason: null,
      createdAt: "2026-12-20T10:00:00.000Z",
      state: "active",
    });
    expect(String(data["id"])).toMatch(/^key_[0-9a-f-]{36}$/);
    expect(store.keys).toHaveLength(1);
    expect(response.body.toLowerCase()).not.toContain("hash");
  });

  it("issues a test key with an expiry", async () => {
    const { post, grantRole, seedAgent } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();

    const response = await post(keysPath(agentId), {
      mode: AgentKeyModes.TEST,
      expiresAt: inDays(30),
    });

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({ mode: "test", expiresAt: inDays(30) });
    expect(String(dataOf(response)["secret"])).toMatch(/^vf_test_/);
  });

  it("accepts an empty body", async () => {
    const { post, grantRole, seedAgent } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();

    const response = await post(keysPath(agentId), undefined);

    expect(response.statusCode).toBe(201);
  });
});

describe("GET /workspaces/:ws/agents/:agentId/keys", () => {
  it("returns 401 without a bearer token", async () => {
    const { get, seedAgent } = await setup();
    const agentId = await seedAgent();

    const response = await get(keysPath(agentId), {});

    expect(response.statusCode).toBe(401);
  });

  it("returns 403 for a caller without the read grant", async () => {
    const { get, seedAgent } = await setup();
    const agentId = await seedAgent();

    const response = await get(keysPath(agentId));

    expect(response.statusCode).toBe(403);
  });

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["a key_ id", "key_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "agt_123"],
  ])("returns 404 for a malformed agent id (%s)", async (_n, id) => {
    const { get, grantRole } = await setup();
    grantRole("viewer");

    const response = await get(`${wsPath(WS)}/agents/${id}/keys`);

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns the same 404 for an agent of another workspace", async () => {
    const { get, grantRole, seedAgent } = await setup();
    grantRole("viewer");
    const foreign = await seedAgent("support-bot", OTHER_WS);

    const response = await get(keysPath(foreign));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it.each([["0"], ["101"], ["abc"]])(
    "returns 400 VF_VALIDATION_FAILED for limit=%s",
    async (limit) => {
      const { get, grantRole, seedAgent } = await setup();
      grantRole("viewer");
      const agentId = await seedAgent();

      const response = await get(`${keysPath(agentId)}?limit=${limit}`);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );

  it("returns 400 VF_VALIDATION_FAILED for an unknown query parameter", async () => {
    const { get, grantRole, seedAgent } = await setup();
    grantRole("viewer");
    const agentId = await seedAgent();

    const response = await get(`${keysPath(agentId)}?status=active`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("lets a viewer list the keys, without a secret or a hash anywhere", async () => {
    const { get, grantRole, seedAgent, seedKey, generator } = await setup();
    grantRole("viewer");
    const agentId = await seedAgent();
    const first = await seedKey(agentId);
    const second = await seedKey(agentId, { mode: AgentKeyModes.TEST });

    const response = await get(keysPath(agentId));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Keys retrieved.");
    const items = itemsOf(response);
    expect(items.map((item) => item["id"]).sort()).toEqual(
      [publicKeyId(first.id), publicKeyId(second.id)].sort(),
    );
    for (const item of items) {
      expect(keysOf(item)).toEqual(KEY_KEYS);
    }
    expect(metaOf(response)).toEqual({ page: 1, limit: 50, totalItems: 2, totalPages: 1 });
    expectNoSecretOrHash(response, generator.issued);
  });

  it("lists only the keys of the named agent", async () => {
    const { get, grantRole, seedAgent, seedKey } = await setup();
    grantRole("viewer");
    const agentId = await seedAgent("first-bot");
    const otherAgentId = await seedAgent("second-bot");
    const mine = await seedKey(agentId);
    await seedKey(otherAgentId);

    const response = await get(keysPath(agentId));

    expect(itemsOf(response).map((item) => item["id"])).toEqual([publicKeyId(mine.id)]);
  });

  it("shows a revoked key with its state and reason", async () => {
    const { get, post, grantRole, seedAgent, seedKey } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    const key = await seedKey(agentId);
    await post(revokePath(publicKeyId(key.id)), { reason: "rotated" });

    const response = await get(keysPath(agentId));

    expect(itemsOf(response)[0]).toMatchObject({
      state: "revoked",
      revokeReason: "rotated",
      revokedAt: "2026-12-20T10:00:00.000Z",
    });
  });

  it("pages with page numbers: meta gives the page, the limit and the totals", async () => {
    const { get, grantRole, seedAgent, seedKey } = await setup();
    grantRole("viewer");
    const agentId = await seedAgent();
    await seedKey(agentId);
    await seedKey(agentId);

    const page2 = await get(`${keysPath(agentId)}?limit=1&page=2`);

    expect(itemsOf(page2)).toHaveLength(1);
    expect(metaOf(page2)).toEqual({ page: 2, limit: 1, totalItems: 2, totalPages: 2 });
  });
});

describe("POST /workspaces/:ws/keys/:keyId/revoke", () => {
  it("returns 401 without a bearer token", async () => {
    const { post, seedAgent, seedKey, store } = await setup();
    const key = await seedKey(await seedAgent());

    const response = await post(revokePath(publicKeyId(key.id)), {}, {});

    expect(response.statusCode).toBe(401);
    expect(store.keys[0]?.key.revokedAt).toBeNull();
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { post, seedAgent, seedKey } = await setup();
    const key = await seedKey(await seedAgent());

    const response = await post(`/workspaces/ws_123/keys/${publicKeyId(key.id)}/revoke`, {});

    expect(response.statusCode).toBe(404);
  });

  it.each(["viewer", "approver"] as const)(
    "returns 403 VF_FORBIDDEN for an %s, and revokes nothing",
    async (role) => {
      const { post, grantRole, seedAgent, seedKey, store } = await setup();
      grantRole(role);
      const key = await seedKey(await seedAgent());

      const response = await post(revokePath(publicKeyId(key.id)), {});

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(store.keys[0]?.key.revokedAt).toBeNull();
    },
  );

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an agt_ id", "agt_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "key_123"],
  ])("returns 404 for a malformed key id (%s) without echoing it", async (_n, id) => {
    const { post, grantRole, seedAgent, seedKey, store } = await setup();
    grantRole("admin");
    await seedKey(await seedAgent());

    const response = await post(revokePath(id), {});

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(response.body).not.toContain(id);
    expect(store.keys[0]?.key.revokedAt).toBeNull();
  });

  it("returns 404 VF_NOT_FOUND for an unknown key", async () => {
    const { post, grantRole } = await setup();
    grantRole("admin");

    const response = await post(
      revokePath(publicKeyId("0193a5e0-0000-7000-8000-0000000000ff")),
      {},
    );

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns the same 404 for a key of another workspace and revokes nothing", async () => {
    const { post, grantRole, seedAgent, seedKey, store } = await setup();
    grantRole("admin");
    const foreignAgent = await seedAgent("support-bot", OTHER_WS);
    const foreign = await seedKey(foreignAgent, {}, OTHER_WS);

    const response = await post(revokePath(publicKeyId(foreign.id)), {});

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.keys[0]?.key.revokedAt).toBeNull();
  });

  it.each([
    ["an unknown reason", { reason: "boredom" }],
    ["a reason that is not a string", { reason: 1 }],
    ["a null reason", { reason: null }],
    ["a keyId", { keyId: "key_0193a5e0-0000-7000-8000-000000000099" }],
    ["a revokedAt", { revokedAt: "2026-12-20T10:00:00.000Z" }],
    ["a workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and revokes nothing", async (_n, body) => {
    const { post, grantRole, seedAgent, seedKey, store } = await setup();
    grantRole("admin");
    const key = await seedKey(await seedAgent());

    const response = await post(revokePath(publicKeyId(key.id)), body);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.keys[0]?.key.revokedAt).toBeNull();
  });

  it("returns 409 VF_CONFLICT when the key is already revoked", async () => {
    const { post, grantRole, seedAgent, seedKey } = await setup();
    grantRole("admin");
    const key = await seedKey(await seedAgent());
    await post(revokePath(publicKeyId(key.id)), {});

    const response = await post(revokePath(publicKeyId(key.id)), {});

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
  });

  it("revokes with an empty object body, defaulting the reason to other", async () => {
    const { post, grantRole, seedAgent, seedKey, store } = await setup();
    grantRole("admin");
    const key = await seedKey(await seedAgent());

    const response = await post(revokePath(publicKeyId(key.id)), {});

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Key revoked.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(KEY_KEYS);
    expect(data).toMatchObject({
      id: publicKeyId(key.id),
      state: "revoked",
      revokeReason: "other",
      revokedAt: "2026-12-20T10:00:00.000Z",
    });
    expect(store.keys[0]?.key.revokedAt).toEqual(T0);
  });

  it("revokes with no body at all", async () => {
    const { post, grantRole, seedAgent, seedKey } = await setup();
    grantRole("admin");
    const key = await seedKey(await seedAgent());

    const response = await post(revokePath(publicKeyId(key.id)), undefined);

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)["state"]).toBe("revoked");
  });

  it("revokes with the given reason and never returns the secret or a hash", async () => {
    const { post, grantRole, seedAgent, seedKey, generator } = await setup();
    grantRole("admin");
    const key = await seedKey(await seedAgent());

    const response = await post(revokePath(publicKeyId(key.id)), { reason: "compromised" });

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)["revokeReason"]).toBe("compromised");
    expectNoSecretOrHash(response, generator.issued);
  });

  it("frees a slot so a third key can be issued after a revoke", async () => {
    const { post, grantRole, seedAgent, seedKey } = await setup();
    grantRole("admin");
    const agentId = await seedAgent();
    const first = await seedKey(agentId);
    await seedKey(agentId);
    await post(revokePath(publicKeyId(first.id)), {});

    const response = await post(keysPath(agentId), {});

    expect(response.statusCode).toBe(201);
  });
});
