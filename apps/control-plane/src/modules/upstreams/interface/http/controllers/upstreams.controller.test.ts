import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { InMemoryUpstreamsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-upstreams-transaction.ts";
import {
  RECORDING_KEK_ID,
  RecordingCredentialSealer,
} from "../../../../../../test/fakes/upstreams/services/recording-credential-sealer.ts";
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
import type { IAddUpstreamInput } from "../../../application/ports/use-cases/add-upstream.use-case.port.ts";
import { ArchiveUpstreamUseCase } from "../../../application/use-cases/archive-upstream.use-case.ts";
import { ARCHIVE_UPSTREAM } from "../../../application/ports/use-cases/archive-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "../../../application/use-cases/add-upstream.use-case.ts";
import { ADD_UPSTREAM } from "../../../application/ports/use-cases/add-upstream.use-case.port.ts";
import { GetUpstreamUseCase } from "../../../application/use-cases/get-upstream.use-case.ts";
import { GET_UPSTREAM } from "../../../application/ports/use-cases/get-upstream.use-case.port.ts";
import { ListUpstreamsUseCase } from "../../../application/use-cases/list-upstreams.use-case.ts";
import { LIST_UPSTREAMS } from "../../../application/ports/use-cases/list-upstreams.use-case.port.ts";
import { UpdateUpstreamUseCase } from "../../../application/use-cases/update-upstream.use-case.ts";
import { UPDATE_UPSTREAM } from "../../../application/ports/use-cases/update-upstream.use-case.port.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { LlmProviders } from "../../../domain/enums/llm-provider.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsController } from "./upstreams.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const AGENT_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;
const SECRET = "sk-live-0123456789abcdefWXYZ";
const BASE_URL = "https://mcp.example.com/v1";
const OTHER_ORIGIN_URL = "https://mcp.other-example.com/v1";

const UPSTREAM_KEYS = [
  "authHeaderName",
  "authType",
  "baseUrl",
  "createdAt",
  "credentialHint",
  "credentialVersion",
  "id",
  "kind",
  "lastSyncedAt",
  "name",
  "provider",
  "status",
  "transport",
  "updatedAt",
  "version",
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
  return `/workspaces/ws_${workspaceUuid(n)}/upstreams`;
}

function upstreamPath(id: string, n = WS): string {
  return `${wsPath(n)}/${id}`;
}

function publicId(uuid: string): string {
  return `up_${uuid}`;
}

function expectNoCredentialMaterial(
  response: LightMyRequestResponse,
  submitted: readonly string[] = [SECRET],
): void {
  for (const forbidden of ["ciphertext", "nonce", "wrappedDek", "kekId", RECORDING_KEK_ID]) {
    expect(response.body).not.toContain(forbidden);
  }
  for (const value of submitted) {
    expect(response.body).not.toContain(value);
  }
}

function mcpBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "github",
    kind: "mcp_remote",
    baseUrl: BASE_URL,
    transport: "streamable_http",
    authType: "bearer",
    credential: { secret: SECRET },
    ...overrides,
  };
}

async function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryUpstreamsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const grants: { userId: string; workspaceId: string; action: string }[] = [];
  const authorizer = new FakeWorkspaceAuthorizer(["read", "manage_agents"], grants);
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [UpstreamsController],
    providers: [
      { provide: ADD_UPSTREAM, useValue: addUpstream },
      { provide: LIST_UPSTREAMS, useValue: new ListUpstreamsUseCase({ transaction }) },
      { provide: GET_UPSTREAM, useValue: new GetUpstreamUseCase({ transaction }) },
      {
        provide: UPDATE_UPSTREAM,
        useValue: new UpdateUpstreamUseCase({ transaction, sealer, clock }),
      },
      { provide: ARCHIVE_UPSTREAM, useValue: new ArchiveUpstreamUseCase({ transaction, clock }) },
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

  async function seed(overrides: Partial<IAddUpstreamInput> = {}, ws = WS) {
    return addUpstream.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(ws)),
      userId: UserId.create(USER_ID),
      ip: null,
      name: "github",
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: BASE_URL,
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.BEARER,
      credential: { secret: SECRET },
      ...overrides,
    });
  }

  function seedGrant(upstreamId: string, ws = WS): void {
    store.grants.push({
      workspaceId: workspaceUuid(ws),
      upstreamId,
      agentId: AGENT_UUID,
      agentName: "support-bot",
      agentArchived: false,
    });
  }

  return {
    nest: created,
    store,
    sealer,
    grant,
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

describe("POST /workspaces/:ws/upstreams", () => {
  it("returns 401 without a bearer token", async () => {
    const { post, store } = await setup();

    const response = await post(wsPath(WS), mcpBody(), {});

    expect(response.statusCode).toBe(401);
    expect(store.isEmpty()).toBe(true);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { post } = await setup();

    const response = await post("/workspaces/ws_123/upstreams", mcpBody());

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who only has the read grant, and stores nothing", async () => {
    const { post, grant, store } = await setup();
    grant("read");

    const response = await post(wsPath(WS), mcpBody());

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(store.isEmpty()).toBe(true);
  });

  it.each([
    ["workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["kekId", { kekId: "attacker-kek" }],
    ["status", { status: "disabled" }],
    ["createdBy", { createdBy: USER_ID }],
    ["version", { version: 5 }],
    ["an unknown credential field", { credential: { secret: SECRET, kekId: "attacker-kek" } }],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an unknown field (%s) and stores nothing",
    async (_n, extra) => {
      const { post, grant, store } = await setup();
      grant("manage_agents");

      const response = await post(wsPath(WS), mcpBody(extra));

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.isEmpty()).toBe(true);
    },
  );

  it.each([
    ["an unknown kind", { kind: "mcp_other" }],
    ["an unknown transport", { transport: "websocket" }],
    ["an unknown auth type", { authType: "oauth" }],
    ["an unknown provider", { kind: "llm_provider", provider: "mistral", transport: undefined }],
    ["a missing name", { name: undefined }],
    ["a missing kind", { kind: undefined }],
    ["a missing auth type", { authType: undefined }],
    ["a name that is not a string", { name: 5 }],
    ["a base URL that is not a string", { baseUrl: 5 }],
    ["a credential that is not an object", { credential: "text" }],
    ["a secret that is not a string", { credential: { secret: 12345 } }],
    ["a null base URL", { baseUrl: null }],
    ["a null transport", { transport: null }],
    ["a null auth header name", { authType: "custom_header", authHeaderName: null }],
    ["a null credential", { credential: null }],
    ["a null secret", { credential: { secret: null } }],
    ["a null provider", { kind: "llm_provider", provider: null, transport: undefined }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and stores nothing", async (_n, overrides) => {
    const { post, grant, store } = await setup();
    grant("manage_agents");

    const response = await post(wsPath(WS), mcpBody(overrides));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.isEmpty()).toBe(true);
  });

  it.each([
    ["a newline", "line-one-credential\nline-two"],
    ["a carriage return", "line-one-credential\rline-two"],
    ["a leading space", " leading-space-credential"],
    ["a trailing space", "trailing-space-credential "],
    ["a non-ASCII character", "credential-with-\u00e9-accent"],
    ["more than 4096 characters", "c".repeat(4097)],
  ])("returns 400 for a credential secret with %s and does not echo it", async (_n, value) => {
    const { post, grant, store } = await setup();
    grant("manage_agents");

    const response = await post(wsPath(WS), mcpBody({ credential: { secret: value } }));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain(value.slice(0, 20));
    expect(response.body).not.toContain("line-one-credential");
    expect(store.isEmpty()).toBe(true);
  });

  it("returns 400 for a basic-auth password with a newline and does not echo it", async () => {
    const { post, grant, store } = await setup();
    grant("manage_agents");

    const response = await post(
      wsPath(WS),
      mcpBody({
        authType: "basic",
        credential: { username: "svc-user", password: "pass-word-first\npass-word-second" },
      }),
    );

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain("pass-word-first");
    expect(response.body).not.toContain("pass-word-second");
    expect(store.isEmpty()).toBe(true);
  });

  it("returns 400 for a basic-auth username with a colon", async () => {
    const { post, grant, store } = await setup();
    grant("manage_agents");

    const response = await post(
      wsPath(WS),
      mcpBody({
        authType: "basic",
        credential: { username: "svc:user", password: "pass-word-long-enough" },
      }),
    );

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.isEmpty()).toBe(true);
  });

  it.each([
    ["auth type none with a credential", { authType: "none" }],
    ["auth type bearer without a credential", { credential: undefined }],
    ["a custom header without a header name", { authType: "custom_header" }],
    ["a header name on a bearer upstream", { authHeaderName: "x-api-key" }],
    ["a forbidden header name", { authType: "custom_header", authHeaderName: "host" }],
    ["a plain http base URL", { baseUrl: "http://mcp.example.com/v1" }],
    ["a localhost base URL", { baseUrl: "https://localhost/v1" }],
    ["a cloud metadata base URL", { baseUrl: "https://169.254.169.254/latest" }],
    ["a base URL with credentials", { baseUrl: "https://user:pw@mcp.example.com/v1" }],
    ["a name with upper-case letters", { name: "GitHub" }],
    ["a remote MCP upstream without a transport", { transport: undefined }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and stores nothing", async (_n, overrides) => {
    const { post, grant, store } = await setup();
    grant("manage_agents");

    const response = await post(wsPath(WS), mcpBody(overrides));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain(SECRET);
    expect(store.isEmpty()).toBe(true);
  });

  it("returns 409 VF_CONFLICT when the name is taken in this workspace", async () => {
    const { post, grant, seed, store } = await setup();
    grant("manage_agents");
    await seed();

    const response = await post(wsPath(WS), mcpBody());

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.upstreams.size).toBe(1);
  });

  it("accepts a name that another workspace already uses", async () => {
    const { post, grant, seed } = await setup();
    grant("manage_agents");
    await seed({}, OTHER_WS);

    const response = await post(wsPath(WS), mcpBody());

    expect(response.statusCode).toBe(201);
  });

  it("adds a remote MCP upstream and answers 201 with the public fields only", async () => {
    const { post, grant, store } = await setup();
    grant("manage_agents");

    const response = await post(wsPath(WS), mcpBody());

    expect(response.statusCode).toBe(201);
    expect(bodyOf(response)["message"]).toBe("Upstream added.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(UPSTREAM_KEYS);
    expect(data).toMatchObject({
      id: publicId("0193a5e0-0000-7000-8000-000000000001"),
      name: "github",
      kind: "mcp_remote",
      provider: null,
      baseUrl: BASE_URL,
      transport: "streamable_http",
      authType: "bearer",
      authHeaderName: null,
      status: "active",
      lastSyncedAt: null,
      credentialVersion: 1,
      credentialHint: "WXYZ",
      createdAt: "2026-12-08T10:00:00.000Z",
      updatedAt: "2026-12-08T10:00:00.000Z",
      version: 1,
    });
    expect(store.upstreams.size).toBe(1);
    expect(store.credentials).toHaveLength(1);
    expectNoCredentialMaterial(response);
  });

  it("adds an LLM provider upstream with a provider and no transport", async () => {
    const { post, grant } = await setup();
    grant("manage_agents");

    const response = await post(wsPath(WS), {
      name: "openai-main",
      kind: "llm_provider",
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      authType: "bearer",
      credential: { secret: SECRET },
    });

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({
      kind: "llm_provider",
      provider: "openai",
      transport: null,
      baseUrl: "https://api.openai.com/v1",
    });
    expectNoCredentialMaterial(response);
  });

  it("adds a custom-header upstream and returns the header name", async () => {
    const { post, grant } = await setup();
    grant("manage_agents");

    const response = await post(
      wsPath(WS),
      mcpBody({ authType: "custom_header", authHeaderName: "x-api-key" }),
    );

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({
      authType: "custom_header",
      authHeaderName: "x-api-key",
      credentialVersion: 1,
    });
    expectNoCredentialMaterial(response);
  });

  it("adds a basic-auth upstream and never returns the password", async () => {
    const { post, grant } = await setup();
    grant("manage_agents");
    const password = "basic-pass-0123456789-WXYZ";

    const response = await post(
      wsPath(WS),
      mcpBody({ authType: "basic", credential: { username: "svc-user", password } }),
    );

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)["credentialHint"]).toBe("WXYZ");
    expectNoCredentialMaterial(response, [password, "svc-user"]);
  });

  it("adds an upstream with auth type none and no credential", async () => {
    const { post, grant, store } = await setup();
    grant("manage_agents");

    const response = await post(wsPath(WS), mcpBody({ authType: "none", credential: undefined }));

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({
      authType: "none",
      credentialVersion: null,
      credentialHint: null,
    });
    expect(store.credentials).toHaveLength(0);
  });

  it("gives no hint for a credential shorter than 16 characters", async () => {
    const { post, grant } = await setup();
    grant("manage_agents");

    const response = await post(wsPath(WS), mcpBody({ credential: { secret: "short-secret-1" } }));

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)["credentialHint"]).toBe("");
    expect(response.body).not.toContain("short-secret-1");
  });
});

describe("GET /workspaces/:ws/upstreams", () => {
  it("returns 401 without a bearer token", async () => {
    const { get } = await setup();

    const response = await get(wsPath(WS), {});

    expect(response.statusCode).toBe(401);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { get } = await setup();

    const response = await get("/workspaces/ws_123/upstreams");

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
      const { get, grant } = await setup();
      grant("read");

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
    const { get, grant } = await setup();
    grant("read");

    const response = await get(`${wsPath(WS)}?page=${page}`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("returns 400 VF_VALIDATION_FAILED for an unknown query parameter", async () => {
    const { get, grant } = await setup();
    grant("read");

    const response = await get(`${wsPath(WS)}?status=active`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("returns 400 VF_VALIDATION_FAILED for an unknown kind", async () => {
    const { get, grant } = await setup();
    grant("read");

    const response = await get(`${wsPath(WS)}?kind=database`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("lists only this workspace's upstreams, with the public fields and no credential data", async () => {
    const { get, grant, seed } = await setup();
    grant("read");
    const first = await seed({ name: "github" });
    await seed({ name: "other-workspace-upstream" }, OTHER_WS);

    const response = await get(wsPath(WS));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Upstreams retrieved.");
    const items = itemsOf(response);
    expect(items.map((item) => item["id"])).toEqual([publicId(first.id)]);
    expect(keysOf(items[0] ?? {})).toEqual(UPSTREAM_KEYS);
    expect(items[0]).toMatchObject({
      name: "github",
      credentialVersion: 1,
      credentialHint: "WXYZ",
    });
    expect(metaOf(response)).toEqual({ page: 1, limit: 50, totalItems: 1, totalPages: 1 });
    expectNoCredentialMaterial(response);
  });

  it("excludes archived upstreams", async () => {
    const { get, grant, seed, nest } = await setup();
    grant("read");
    grant("manage_agents");
    const kept = await seed({ name: "kept" });
    const archived = await seed({ name: "archived-one" });
    await nest.inject({
      method: "DELETE",
      url: upstreamPath(publicId(archived.id)),
      headers: AUTH,
    });

    const response = await get(wsPath(WS));

    expect(itemsOf(response).map((item) => item["id"])).toEqual([publicId(kept.id)]);
  });

  it("filters by kind", async () => {
    const { get, grant, seed } = await setup();
    grant("read");
    await seed({ name: "github" });
    const llm = await seed({
      name: "openai-main",
      kind: UpstreamKinds.LLM_PROVIDER,
      provider: LlmProviders.OPENAI,
      baseUrl: "https://api.openai.com/v1",
      transport: undefined,
    });

    const response = await get(`${wsPath(WS)}?kind=llm_provider`);

    expect(response.statusCode).toBe(200);
    expect(itemsOf(response).map((item) => item["id"])).toEqual([publicId(llm.id)]);
  });

  it("pages with page numbers: meta gives the page, the limit and the totals", async () => {
    const { get, grant, seed } = await setup();
    grant("read");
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

describe("GET /workspaces/:ws/upstreams/:upstreamId", () => {
  it("returns 401 without a bearer token", async () => {
    const { get, seed } = await setup();
    const upstream = await seed();

    const response = await get(upstreamPath(publicId(upstream.id)), {});

    expect(response.statusCode).toBe(401);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { get, seed } = await setup();
    const upstream = await seed();

    const response = await get(`/workspaces/ws_123/upstreams/${publicId(upstream.id)}`);

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller without the read grant", async () => {
    const { get, seed } = await setup();
    const upstream = await seed();

    const response = await get(upstreamPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(403);
  });

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an agt_ id", "agt_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "up_123"],
    ["an upper-case UUID", "up_0193A5E0-0000-7000-8000-000000000001"],
  ])("returns 404 for a malformed upstream id (%s)", async (_n, id) => {
    const { get, grant, seed } = await setup();
    grant("read");
    await seed();

    const response = await get(upstreamPath(id));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns 404 VF_NOT_FOUND for an unknown upstream", async () => {
    const { get, grant } = await setup();
    grant("read");

    const response = await get(upstreamPath(publicId("0193a5e0-0000-7000-8000-0000000000ff")));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns the same 404 for an upstream of another workspace", async () => {
    const { get, grant, seed } = await setup();
    grant("read");
    const foreign = await seed({}, OTHER_WS);

    const response = await get(upstreamPath(publicId(foreign.id)));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(response.body).not.toContain("github");
  });

  it("returns 404 for an archived upstream", async () => {
    const { get, del, grant, seed } = await setup();
    grant("read");
    grant("manage_agents");
    const upstream = await seed();
    await del(upstreamPath(publicId(upstream.id)));

    const response = await get(upstreamPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(404);
  });

  it("returns the upstream with grantedAgents and no credential data", async () => {
    const { get, grant, seed, seedGrant } = await setup();
    grant("read");
    const upstream = await seed();
    seedGrant(upstream.id);

    const response = await get(upstreamPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Upstream retrieved.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual([...UPSTREAM_KEYS, "grantedAgents"].sort());
    expect(data).toMatchObject({
      id: publicId(upstream.id),
      name: "github",
      credentialVersion: 1,
      credentialHint: "WXYZ",
      grantedAgents: [{ agentId: `agt_${AGENT_UUID}`, agentName: "support-bot" }],
    });
    expectNoCredentialMaterial(response);
  });

  it("returns an empty grantedAgents list when no agent has a grant", async () => {
    const { get, grant, seed } = await setup();
    grant("read");
    const upstream = await seed();

    const response = await get(upstreamPath(publicId(upstream.id)));

    expect(dataOf(response)["grantedAgents"]).toEqual([]);
  });
});

describe("PATCH /workspaces/:ws/upstreams/:upstreamId", () => {
  it("returns 401 without a bearer token", async () => {
    const { patch, seed, store } = await setup();
    const upstream = await seed();

    const response = await patch(
      upstreamPath(publicId(upstream.id)),
      { version: 1, status: "disabled" },
      {},
    );

    expect(response.statusCode).toBe(401);
    expect(store.upstreams.get(upstream.id)?.status).toBe("active");
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { patch, seed } = await setup();
    const upstream = await seed();

    const response = await patch(`/workspaces/ws_123/upstreams/${publicId(upstream.id)}`, {
      version: 1,
      status: "disabled",
    });

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who only has the read grant, and changes nothing", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("read");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      status: "disabled",
    });

    expect(response.statusCode).toBe(403);
    expect(store.upstreams.get(upstream.id)?.status).toBe("active");
    expect(store.upstreams.get(upstream.id)?.version).toBe(1);
  });

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an agt_ id", "agt_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "up_123"],
  ])("returns 404 for a malformed upstream id (%s)", async (_n, id) => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(id), { version: 1, status: "disabled" });

    expect(response.statusCode).toBe(404);
    expect(store.upstreams.get(upstream.id)?.version).toBe(1);
  });

  it("returns 404 VF_NOT_FOUND for an unknown upstream", async () => {
    const { patch, grant } = await setup();
    grant("manage_agents");

    const response = await patch(upstreamPath(publicId("0193a5e0-0000-7000-8000-0000000000ff")), {
      version: 1,
      status: "disabled",
    });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns the same 404 for an upstream of another workspace and changes nothing", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const foreign = await seed({}, OTHER_WS);

    const response = await patch(upstreamPath(publicId(foreign.id)), {
      version: 1,
      status: "disabled",
    });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.upstreams.get(foreign.id)?.status).toBe("active");
    expect(store.upstreams.get(foreign.id)?.version).toBe(1);
  });

  it.each([
    ["a name (it cannot be renamed)", { name: "renamed" }],
    ["a workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["a kekId", { kekId: "attacker-kek" }],
    ["a kind", { kind: "llm_provider" }],
    ["an authType", { authType: "none" }],
    ["an unreachable status", { status: "unreachable" }],
    ["an archived status", { status: "archived" }],
    ["a status that is not a string", { status: 1 }],
    ["an unknown transport", { transport: "websocket" }],
    ["a base URL that is not a string", { baseUrl: 5 }],
    ["an unknown credential field", { credential: { secret: SECRET, kekId: "attacker-kek" } }],
    ["a version given as a string", { version: "1" }],
    ["a version of 0", { version: 0 }],
    ["a fractional version", { version: 1.5 }],
    ["a missing version", { version: undefined }],
    ["a null base URL", { baseUrl: null }],
    ["a null transport", { transport: null }],
    ["a null status", { status: null }],
    ["a null credential", { credential: null }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and changes nothing", async (_n, overrides) => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      status: "disabled",
      ...overrides,
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.upstreams.get(upstream.id)?.version).toBe(1);
    expect(store.upstreams.get(upstream.id)?.name.value).toBe("github");
  });

  it("returns 400 when the base URL moves to another origin without a credential", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      baseUrl: OTHER_ORIGIN_URL,
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.upstreams.get(upstream.id)?.baseUrl?.value).toBe(BASE_URL);
    expect(store.upstreams.get(upstream.id)?.version).toBe(1);
    expect(store.credentials).toHaveLength(1);
  });

  it("returns 400 for an unsafe new base URL and does not echo the credential", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      baseUrl: "https://169.254.169.254/latest",
      credential: { secret: "new-credential-0123456789" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain("new-credential-0123456789");
    expect(store.upstreams.get(upstream.id)?.version).toBe(1);
  });

  it("returns 400 for a new credential with a newline and does not echo it", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      baseUrl: OTHER_ORIGIN_URL,
      credential: { secret: "new-credential-line-one\nline-two" },
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain("new-credential-line-one");
    expect(store.credentials).toHaveLength(1);
  });

  it("returns 409 VF_VERSION_CONFLICT for a stale version and changes nothing", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 2,
      status: "disabled",
    });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_VERSION_CONFLICT");
    expect(store.upstreams.get(upstream.id)?.status).toBe("active");
    expect(store.upstreams.get(upstream.id)?.version).toBe(1);
  });

  it("returns 409 VF_CONFLICT for an archived upstream", async () => {
    const { patch, del, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    await del(upstreamPath(publicId(upstream.id)));

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 2,
      status: "disabled",
    });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
  });

  it("disables the upstream and answers 200 with the bumped version", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      status: "disabled",
    });

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Upstream updated.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(UPSTREAM_KEYS);
    expect(data).toMatchObject({
      id: publicId(upstream.id),
      name: "github",
      status: "disabled",
      version: 2,
      credentialVersion: 1,
    });
    expect(store.upstreams.get(upstream.id)?.status).toBe("disabled");
    expectNoCredentialMaterial(response);
  });

  it("returns 400 when only the path of the base URL changes without a credential", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      baseUrl: "https://mcp.example.com/v2",
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["details"]).toEqual([{ field: "credential", rule: "required" }]);
    expect(store.upstreams.get(upstream.id)?.baseUrl?.value).toBe(BASE_URL);
  });

  it("moves to another origin with a new credential and rotates it", async () => {
    const { patch, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    const newSecret = "new-credential-0123456789-ABCD";

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      baseUrl: OTHER_ORIGIN_URL,
      credential: { secret: newSecret },
    });

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)).toMatchObject({
      baseUrl: OTHER_ORIGIN_URL,
      version: 2,
      credentialVersion: 2,
      credentialHint: "ABCD",
    });
    expect(store.credentials).toHaveLength(2);
    expectNoCredentialMaterial(response, [SECRET, newSecret]);
  });

  it("answers 200 without a version bump when nothing changes", async () => {
    const { patch, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await patch(upstreamPath(publicId(upstream.id)), {
      version: 1,
      status: "active",
    });

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)["version"]).toBe(1);
  });
});

describe("DELETE /workspaces/:ws/upstreams/:upstreamId", () => {
  it("returns 401 without a bearer token", async () => {
    const { del, seed, store } = await setup();
    const upstream = await seed();

    const response = await del(upstreamPath(publicId(upstream.id)), {});

    expect(response.statusCode).toBe(401);
    expect(store.upstreams.get(upstream.id)?.isArchived()).toBe(false);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { del, seed } = await setup();
    const upstream = await seed();

    const response = await del(`/workspaces/ws_123/upstreams/${publicId(upstream.id)}`);

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who only has the read grant, and archives nothing", async () => {
    const { del, grant, seed, store } = await setup();
    grant("read");
    const upstream = await seed();

    const response = await del(upstreamPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(403);
    expect(store.upstreams.get(upstream.id)?.isArchived()).toBe(false);
  });

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an agt_ id", "agt_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "up_123"],
  ])("returns 404 for a malformed upstream id (%s)", async (_n, id) => {
    const { del, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await del(upstreamPath(id));

    expect(response.statusCode).toBe(404);
    expect(store.upstreams.get(upstream.id)?.isArchived()).toBe(false);
  });

  it("returns 404 VF_NOT_FOUND for an unknown upstream", async () => {
    const { del, grant } = await setup();
    grant("manage_agents");

    const response = await del(upstreamPath(publicId("0193a5e0-0000-7000-8000-0000000000ff")));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns the same 404 for an upstream of another workspace and archives nothing", async () => {
    const { del, grant, seed, store } = await setup();
    grant("manage_agents");
    const foreign = await seed({}, OTHER_WS);

    const response = await del(upstreamPath(publicId(foreign.id)));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.upstreams.get(foreign.id)?.isArchived()).toBe(false);
  });

  it("returns 409 VF_IN_USE while an agent has a grant, and archives nothing", async () => {
    const { del, grant, seed, seedGrant, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    seedGrant(upstream.id);

    const response = await del(upstreamPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_IN_USE");
    expect(store.upstreams.get(upstream.id)?.isArchived()).toBe(false);
  });

  it("returns 409 VF_CONFLICT for an upstream that is already archived", async () => {
    const { del, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    await del(upstreamPath(publicId(upstream.id)));

    const response = await del(upstreamPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
  });

  it("archives the upstream and answers 200 with the archived upstream", async () => {
    const { del, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await del(upstreamPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Upstream archived.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(UPSTREAM_KEYS);
    expect(data).toMatchObject({ id: publicId(upstream.id), name: "github", version: 2 });
    expect(store.upstreams.get(upstream.id)?.isArchived()).toBe(true);
    expectNoCredentialMaterial(response);
  });

  it("frees the name for a new upstream after archiving", async () => {
    const { del, post, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    await del(upstreamPath(publicId(upstream.id)));

    const response = await post(wsPath(WS), mcpBody());

    expect(response.statusCode).toBe(201);
  });
});
