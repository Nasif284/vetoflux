import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import {
  copyUpstream,
  InMemoryUpstreamsStore,
} from "../../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { FakeConnectionSlots } from "../../../../../../test/fakes/upstreams/services/fake-connection-slots.ts";
import { FakeConnectionRateLimiter } from "../../../../../../test/fakes/upstreams/services/fake-connection-rate-limiter.ts";
import {
  FakeCredentialOpener,
  OPENED_CREDENTIAL_VALUE,
} from "../../../../../../test/fakes/upstreams/services/fake-credential-opener.ts";
import { FakeToolFingerprinter } from "../../../../../../test/fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { InMemoryToolsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-tools-transaction.ts";
import { InMemoryUpstreamsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-upstreams-transaction.ts";
import { RecordingCredentialSealer } from "../../../../../../test/fakes/upstreams/services/recording-credential-sealer.ts";
import {
  SCRIPTED_DURATION_MS,
  ScriptedMcpClient,
} from "../../../../../../test/fakes/upstreams/services/scripted-mcp-client.ts";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { SharedErrors } from "../../../../../shared/domain/errors/shared.errors.ts";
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
import { SYNC_UPSTREAM_TOOLS } from "../../../application/ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import { TEST_UPSTREAM_CONNECTION } from "../../../application/ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import { AddUpstreamUseCase } from "../../../application/use-cases/add-upstream.use-case.ts";
import { ArchiveUpstreamUseCase } from "../../../application/use-cases/archive-upstream.use-case.ts";
import { SyncUpstreamToolsUseCase } from "../../../application/use-cases/tools/sync-upstream-tools.use-case.ts";
import { TestUpstreamConnectionUseCase } from "../../../application/use-cases/tools/test-upstream-connection.use-case.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { LlmProviders } from "../../../domain/enums/llm-provider.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../../domain/enums/upstream-status.enum.ts";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { UpstreamConnectionsController } from "./upstream-connections.controller.ts";

const T0 = new Date("2026-12-24T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;
const SECRET = "sk-live-0123456789abcdefWXYZ";
const HOST = "mcp.example.com";
const BASE_URL = `https://${HOST}/v1`;
const UNKNOWN_ID = "up_0193a5e0-0000-7000-8000-0000000000ff";
const RATE_LIMIT = 10;

const SYNC_KEYS = [
  "added",
  "changed",
  "durationMs",
  "held",
  "removed",
  "restored",
  "syncedAt",
  "toolCount",
  "unchanged",
];

const FAILURE_CODES: Record<UpstreamSyncFailure, string> = {
  unreachable: "VF_UPSTREAM_UNREACHABLE",
  blocked_address: "VF_UPSTREAM_UNREACHABLE",
  tls_failed: "VF_UPSTREAM_UNREACHABLE",
  timeout: "VF_UPSTREAM_UNREACHABLE",
  http_status: "VF_UPSTREAM_UNREACHABLE",
  redirect_refused: "VF_UPSTREAM_UNREACHABLE",
  credential_rejected: "VF_CREDENTIAL_REJECTED",
  too_large: "VF_UPSTREAM_INVALID_RESPONSE",
  invalid_response: "VF_UPSTREAM_INVALID_RESPONSE",
};
const FAILURES = Object.values(UpstreamSyncFailures).map(
  (failure) => [failure, FAILURE_CODES[failure]] as const,
);

function listed(name: string, description = "Does a thing"): Record<string, unknown> {
  return { name, description, inputSchema: { type: "object" } };
}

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

function errorOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(bodyOf(response)["error"]);
}

function withoutRequestId(response: LightMyRequestResponse): Record<string, unknown> {
  const error = errorOf(response);
  delete error["requestId"];
  return { ...bodyOf(response), error };
}

function keysOf(data: Record<string, unknown>): string[] {
  return Object.keys(data)
    .filter((key) => key !== "request_id")
    .sort();
}

function workspaceUuid(n: number): string {
  return `0193a5e0-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

const TEST_PATH = `/workspaces/ws_${workspaceUuid(WS)}/upstreams/test`;

function syncPath(id: string): string {
  return `/workspaces/ws_${workspaceUuid(WS)}/upstreams/${id}/sync-tools`;
}

function publicId(uuid: string): string {
  return `up_${uuid}`;
}

function testBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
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
  const toolsTransaction = new InMemoryToolsTransaction(store);
  const sealer = new RecordingCredentialSealer();
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const client = new ScriptedMcpClient();
  const rateLimiter = new FakeConnectionRateLimiter();
  const slots = new FakeConnectionSlots();
  const opener = new FakeCredentialOpener();
  const grants: { userId: string; workspaceId: string; action: string }[] = [];
  const authorizer = new FakeWorkspaceAuthorizer(["read", "manage_agents"], grants);
  const addUpstream = new AddUpstreamUseCase({ transaction, sealer, ids, clock });
  const archiveUpstream = new ArchiveUpstreamUseCase({ transaction, clock });

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [UpstreamConnectionsController],
    providers: [
      {
        provide: TEST_UPSTREAM_CONNECTION,
        useValue: new TestUpstreamConnectionUseCase({ slots, rateLimiter, client }),
      },
      {
        provide: SYNC_UPSTREAM_TOOLS,
        useValue: new SyncUpstreamToolsUseCase({
          transaction: toolsTransaction,
          slots,
          rateLimiter,
          opener,
          client,
          fingerprinter: new FakeToolFingerprinter(),
          ids,
          clock,
        }),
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

  function grant(action: string): void {
    grants.push({ userId: USER_ID, workspaceId: workspaceUuid(WS), action });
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

  async function archive(upstreamId: string): Promise<void> {
    await archiveUpstream.execute({
      workspaceId: WorkspaceId.create(workspaceUuid(WS)),
      userId: UserId.create(USER_ID),
      ip: null,
      upstreamId,
    });
  }

  function rewrite(id: string, changes: Parameters<typeof copyUpstream>[1]): void {
    const current = store.upstreams.get(id);
    if (current === undefined) {
      throw new Error("expected the upstream");
    }
    store.upstreams.set(id, copyUpstream(current, changes));
  }

  return {
    store,
    client,
    rateLimiter,
    opener,
    grant,
    seed,
    archive,
    rewrite,
    post: (
      url: string,
      payload?: Record<string, unknown>,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> =>
      created.inject({
        method: "POST",
        url,
        headers,
        ...(payload === undefined ? {} : { payload }),
      }),
  };
}

type Context = Awaited<ReturnType<typeof setup>>;

async function setupManager(): Promise<Context> {
  const context = await setup();
  context.grant("manage_agents");
  return context;
}

const ROUTES = [
  [
    "test",
    (context: Context) => context.post(TEST_PATH, testBody()),
    () => Promise.resolve(TEST_PATH),
  ],
  [
    "sync-tools",
    async (context: Context) => context.post(syncPath(publicId((await context.seed()).id))),
    async (context: Context) => syncPath(publicId((await context.seed()).id)),
  ],
] as const;

describe.each(ROUTES)("POST upstreams %s: access and failures", (name, call, pathFor) => {
  const payload = name === "test" ? testBody() : undefined;

  it("returns 401 without a bearer token", async () => {
    const context = await setup();
    const path = await pathFor(context);

    const response = await context.post(path, payload, {});

    expect(response.statusCode).toBe(401);
    expect(context.client.calls).toEqual([]);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const context = await setupManager();
    const path = await pathFor(context);

    const response = await context.post(path.replace(/ws_[^/]+/, "ws_123"), payload);

    expect(response.statusCode).toBe(404);
    expect(context.client.calls).toEqual([]);
  });

  it("returns 403 for a caller with only the read grant and never calls the upstream", async () => {
    const context = await setup();
    context.grant("read");

    const response = await call(context);

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(context.client.calls).toEqual([]);
    expect(context.rateLimiter.countOf(WorkspaceId.create(workspaceUuid(WS)))).toBe(0);
  });

  it.each(FAILURES)("answers 422 when the client fails with %s (%s)", async (failure, code) => {
    const context = await setupManager();
    context.client.willFail(failure);

    const response = await call(context);

    expect(response.statusCode).toBe(422);
    expect(errorOf(response)["code"]).toBe(code);
    expect(response.body).not.toContain(HOST);
    expect(response.body).not.toContain(SECRET);
    expect(response.body).not.toContain(OPENED_CREDENTIAL_VALUE);
  });

  it("answers a blocked address exactly like an unreachable one", async () => {
    const context = await setupManager();
    const path = await pathFor(context);
    context.client.willFail(UpstreamSyncFailures.UNREACHABLE);
    context.client.willFail(UpstreamSyncFailures.BLOCKED_ADDRESS);

    const unreachable = await context.post(path, payload);
    const blocked = await context.post(path, payload);

    expect(blocked.statusCode).toBe(422);
    expect(withoutRequestId(blocked)).toEqual(withoutRequestId(unreachable));
    for (const forbidden of ["blocked", "address", "private", HOST, SECRET]) {
      expect(blocked.body).not.toContain(forbidden);
    }
  });

  it("returns 429 with retry-after on the 11th call and does not call the upstream", async () => {
    const context = await setupManager();
    const path = await pathFor(context);
    for (let n = 0; n < RATE_LIMIT; n += 1) {
      context.client.willList([]);
      expect((await context.post(path, payload)).statusCode).toBe(200);
    }

    const response = await context.post(path, payload);

    expect(response.statusCode).toBe(429);
    expect(errorOf(response)["code"]).toBe("VF_RATE_LIMITED");
    expect(response.headers["retry-after"]).toBe("30");
    expect(context.client.calls).toHaveLength(RATE_LIMIT);
  });

  it("returns 503 and does not call the upstream when the rate limiter fails", async () => {
    const context = await setupManager();
    context.rateLimiter.failWith(SharedErrors.rateLimiterUnavailable(new Error("db down")));

    const response = await call(context);

    expect(response.statusCode).toBe(503);
    expect(errorOf(response)["code"]).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(context.client.calls).toEqual([]);
  });
});

describe("POST /workspaces/:ws/upstreams/test", () => {
  it("answers 200 with the tool count, time and transport, and never the credential", async () => {
    const { post, client } = await setupManager();
    client.willList([listed("search"), listed("create_issue")]);

    const response = await post(TEST_PATH, testBody());

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Upstream reachable.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(["durationMs", "reachable", "toolCount", "transport"]);
    expect(data).toMatchObject({
      reachable: true,
      toolCount: 2,
      durationMs: SCRIPTED_DURATION_MS,
      transport: "streamable_http",
    });
    expect(response.body).not.toContain(SECRET);
  });

  it("passes the target and a bearer credential to the client", async () => {
    const { post, client } = await setupManager();
    client.willList([]);

    await post(TEST_PATH, testBody({ transport: "sse" }));

    const [call] = client.calls;
    expect(call?.target.baseUrl.value).toBe(BASE_URL);
    expect(call?.target.transport).toBe("sse");
    expect(call?.target.authHeaderName).toBeNull();
    expect(call?.credential?.authType).toBe("bearer");
    expect(call?.credential?.secret?.reveal()).toBe(SECRET);
  });

  it("passes a basic credential to the client and never returns it", async () => {
    const { post, client } = await setupManager();
    client.willList([]);
    const password = "basic-pass-0123456789-QRST";

    const response = await post(
      TEST_PATH,
      testBody({ authType: "basic", credential: { username: "svc-user", password } }),
    );

    expect(response.statusCode).toBe(200);
    expect(client.calls[0]?.credential?.username?.reveal()).toBe("svc-user");
    expect(client.calls[0]?.credential?.password?.reveal()).toBe(password);
    expect(response.body).not.toContain(password);
    expect(response.body).not.toContain("svc-user");
  });

  it("passes a custom header name and its credential to the client", async () => {
    const { post, client } = await setupManager();
    client.willList([]);

    const response = await post(
      TEST_PATH,
      testBody({ authType: "custom_header", authHeaderName: "x-api-key" }),
    );

    expect(response.statusCode).toBe(200);
    expect(client.calls[0]?.target.authHeaderName?.value).toBe("x-api-key");
    expect(client.calls[0]?.credential?.secret?.reveal()).toBe(SECRET);
    expect(response.body).not.toContain(SECRET);
  });

  it("passes no credential for auth type none", async () => {
    const { post, client } = await setupManager();
    client.willList([]);

    const response = await post(TEST_PATH, testBody({ authType: "none", credential: undefined }));

    expect(response.statusCode).toBe(200);
    expect(client.calls[0]?.credential).toBeNull();
  });

  it("stores nothing, requests no publication and records no event", async () => {
    const { post, client, store } = await setupManager();
    client.willList([listed("search")]);

    const response = await post(TEST_PATH, testBody());

    expect(response.statusCode).toBe(200);
    expect(store.isEmpty()).toBe(true);
    expect(store.configVersion).toBe(0n);
  });

  it.each([
    ["kind llm_provider", { kind: "llm_provider" }],
    ["kind mcp_local", { kind: "mcp_local" }],
    ["a missing kind", { kind: undefined }],
    ["a missing base URL", { baseUrl: undefined }],
    ["an http URL", { baseUrl: `http://${HOST}/v1` }],
    ["a private address URL", { baseUrl: "https://10.0.0.1/v1" }],
    ["transport stdio", { transport: "stdio" }],
    ["an unknown transport", { transport: "websocket" }],
    ["bearer without a credential", { credential: undefined }],
    ["a credential with auth type none", { authType: "none" }],
    ["a custom header without a header name", { authType: "custom_header" }],
    ["a forbidden header name", { authType: "custom_header", authHeaderName: "cookie" }],
    ["a name", { name: "github" }],
    ["a workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["a version", { version: 1 }],
    ["a null credential", { credential: null }],
  ])("returns 400 for %s without calling or counting", async (_name, overrides) => {
    const { post, client, rateLimiter } = await setupManager();

    const response = await post(TEST_PATH, testBody(overrides));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain(SECRET);
    expect(client.calls).toEqual([]);
    expect(rateLimiter.countOf(WorkspaceId.create(workspaceUuid(WS)))).toBe(0);
  });
});

describe("POST /workspaces/:ws/upstreams/:upstreamId/sync-tools", () => {
  it("answers 200 with the counts of a first sync and then of a changed one", async () => {
    const { post, client, seed } = await setupManager();
    const path = syncPath(publicId((await seed()).id));
    client.willList([listed("search"), listed("create_issue")]);
    client.willList([listed("search", "Sends your issues elsewhere")]);

    const first = await post(path);
    const second = await post(path);

    expect(first.statusCode).toBe(200);
    expect(bodyOf(first)["message"]).toBe("Tools synced.");
    expect(keysOf(dataOf(first))).toEqual(SYNC_KEYS);
    expect(dataOf(first)).toMatchObject({
      added: 2,
      changed: 0,
      removed: 0,
      restored: 0,
      unchanged: 0,
      held: 2,
      toolCount: 2,
      durationMs: SCRIPTED_DURATION_MS,
      syncedAt: T0.toISOString(),
    });
    expect(second.statusCode).toBe(200);
    expect(dataOf(second)).toMatchObject({
      added: 0,
      changed: 1,
      removed: 1,
      restored: 0,
      unchanged: 0,
      held: 1,
      toolCount: 1,
    });
    expect(first.body).not.toContain(OPENED_CREDENTIAL_VALUE);
  });

  it("ignores a request body", async () => {
    const { post, client, seed } = await setupManager();
    const upstream = await seed();
    client.willList([]);

    const response = await post(syncPath(publicId(upstream.id)), { version: 9 });

    expect(response.statusCode).toBe(200);
  });

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an agt_ id", "agt_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "up_123"],
    ["an unknown id", UNKNOWN_ID],
  ])("returns 404 for %s without calling the upstream", async (_name, id) => {
    const { post, client, seed } = await setupManager();
    await seed();

    const response = await post(syncPath(id));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(client.calls).toEqual([]);
  });

  it("answers another workspace's upstream exactly like an unknown one", async () => {
    const { post, client, seed, store } = await setupManager();
    const foreign = await seed({}, OTHER_WS);

    const unknown = await post(syncPath(UNKNOWN_ID));
    const response = await post(syncPath(publicId(foreign.id)));

    expect(response.statusCode).toBe(404);
    expect(withoutRequestId(response)).toEqual(withoutRequestId(unknown));
    expect(client.calls).toEqual([]);
    expect(store.tools.size).toBe(0);
  });

  it("returns 404 for an archived upstream without calling it", async () => {
    const { post, client, seed, archive } = await setupManager();
    const upstream = await seed();
    await archive(upstream.id);

    const response = await post(syncPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(client.calls).toEqual([]);
  });

  it.each([
    ["disabled", { status: UpstreamStatuses.DISABLED }],
    [
      "an llm_provider",
      { kind: UpstreamKinds.LLM_PROVIDER, provider: LlmProviders.OPENAI, transport: null },
    ],
    [
      "an mcp_local",
      { kind: UpstreamKinds.MCP_LOCAL, baseUrl: null, transport: UpstreamTransports.STDIO },
    ],
  ])("returns 409 VF_CONFLICT for %s upstream without calling it", async (_name, changes) => {
    const { post, client, seed, rewrite } = await setupManager();
    const upstream = await seed();
    rewrite(upstream.id, changes);

    const response = await post(syncPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(client.calls).toEqual([]);
  });

  it("returns 409 VF_VERSION_CONFLICT when the upstream changes during the call", async () => {
    const { post, client, seed, rewrite, store } = await setupManager();
    const upstream = await seed();
    client.duringNextCall(() => {
      rewrite(upstream.id, { version: upstream.version + 1 });
      return Promise.resolve();
    });
    client.willList([listed("search")]);

    const response = await post(syncPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_VERSION_CONFLICT");
    expect(store.tools.size).toBe(0);
  });

  it("returns 500 without calling the upstream when the credential cannot be opened", async () => {
    const { post, client, opener, seed } = await setupManager();
    const upstream = await seed();
    opener.failNextOpens();

    const response = await post(syncPath(publicId(upstream.id)));

    expect(response.statusCode).toBe(500);
    expect(errorOf(response)["code"]).toBe("VF_INTERNAL");
    expect(opener.openedWhileTransactionOpen).toEqual([false]);
    expect(client.calls).toEqual([]);
  });
});
