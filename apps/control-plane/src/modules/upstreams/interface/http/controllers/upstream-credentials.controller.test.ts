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
import { ADD_UPSTREAM } from "../../../application/ports/use-cases/add-upstream.use-case.port.ts";
import { ARCHIVE_UPSTREAM } from "../../../application/ports/use-cases/archive-upstream.use-case.port.ts";
import { ROTATE_UPSTREAM_CREDENTIAL } from "../../../application/ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import { AddUpstreamUseCase } from "../../../application/use-cases/add-upstream.use-case.ts";
import { ArchiveUpstreamUseCase } from "../../../application/use-cases/archive-upstream.use-case.ts";
import { RotateUpstreamCredentialUseCase } from "../../../application/use-cases/rotate-upstream-credential.use-case.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { UpstreamCredentialsController } from "./upstream-credentials.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;
const SECRET = "sk-live-0123456789abcdefWXYZ";
const NEW_SECRET = "sk-new-9876543210fedcbaABCD";
const BASE_URL = "https://mcp.example.com/v1";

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

function credentialsPath(id: string, n = WS): string {
  return `/workspaces/ws_${workspaceUuid(n)}/upstreams/${id}/credentials`;
}

function publicId(uuid: string): string {
  return `up_${uuid}`;
}

function expectNoCredentialMaterial(
  response: LightMyRequestResponse,
  submitted: readonly string[] = [SECRET, NEW_SECRET],
): void {
  for (const forbidden of ["ciphertext", "nonce", "wrappedDek", "kekId", RECORDING_KEK_ID]) {
    expect(response.body).not.toContain(forbidden);
  }
  for (const value of submitted) {
    expect(response.body).not.toContain(value);
  }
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
    controllers: [UpstreamCredentialsController],
    providers: [
      {
        provide: ROTATE_UPSTREAM_CREDENTIAL,
        useValue: new RotateUpstreamCredentialUseCase({ transaction, sealer, clock }),
      },
      { provide: ADD_UPSTREAM, useValue: addUpstream },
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

  async function archive(upstreamId: string): Promise<void> {
    await moduleRef.get<ArchiveUpstreamUseCase>(ARCHIVE_UPSTREAM).execute({
      workspaceId: WorkspaceId.create(workspaceUuid(WS)),
      userId: UserId.create(USER_ID),
      ip: null,
      upstreamId,
    });
  }

  return {
    store,
    grant,
    seed,
    archive,
    post: (
      url: string,
      payload: Record<string, unknown>,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> => created.inject({ method: "POST", url, headers, payload }),
  };
}

function bearerBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { authType: "bearer", credential: { secret: NEW_SECRET }, ...overrides };
}

describe("POST /workspaces/:ws/upstreams/:upstreamId/credentials", () => {
  it("returns 401 without a bearer token", async () => {
    const { post, seed, store } = await setup();
    const upstream = await seed();

    const response = await post(credentialsPath(publicId(upstream.id)), bearerBody(), {});

    expect(response.statusCode).toBe(401);
    expect(store.credentials).toHaveLength(1);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { post, seed } = await setup();
    const upstream = await seed();

    const response = await post(
      `/workspaces/ws_123/upstreams/${publicId(upstream.id)}/credentials`,
      bearerBody(),
    );

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who only has the read grant, and rotates nothing", async () => {
    const { post, grant, seed, store } = await setup();
    grant("read");
    const upstream = await seed();

    const response = await post(credentialsPath(publicId(upstream.id)), bearerBody());

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(store.credentials).toHaveLength(1);
    expect(store.upstreams.get(upstream.id)?.version).toBe(1);
  });

  it.each([
    ["a bare UUID", "0193a5e0-0000-7000-8000-000000000001"],
    ["an agt_ id", "agt_0193a5e0-0000-7000-8000-000000000001"],
    ["a short id", "up_123"],
  ])("returns 404 for a malformed upstream id (%s)", async (_n, id) => {
    const { post, grant, seed, store } = await setup();
    grant("manage_agents");
    await seed();

    const response = await post(credentialsPath(id), bearerBody());

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.credentials).toHaveLength(1);
  });

  it("returns 404 VF_NOT_FOUND for an unknown upstream", async () => {
    const { post, grant } = await setup();
    grant("manage_agents");

    const response = await post(
      credentialsPath(publicId("0193a5e0-0000-7000-8000-0000000000ff")),
      bearerBody(),
    );

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns the same 404 for an upstream of another workspace and rotates nothing", async () => {
    const { post, grant, seed, store } = await setup();
    grant("manage_agents");
    const foreign = await seed({}, OTHER_WS);

    const response = await post(credentialsPath(publicId(foreign.id)), bearerBody());

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.credentials).toHaveLength(1);
    expect(store.upstreams.get(foreign.id)?.version).toBe(1);
  });

  it.each([
    ["a workspaceId", { workspaceId: workspaceUuid(OTHER_WS) }],
    ["a kekId", { kekId: "attacker-kek" }],
    ["a version", { version: 5 }],
    ["an unknown credential field", { credential: { secret: NEW_SECRET, kekId: "attacker-kek" } }],
    ["an unknown auth type", { authType: "oauth" }],
    ["a missing auth type", { authType: undefined }],
    ["an auth type that is not a string", { authType: 5 }],
    ["a credential that is not an object", { credential: "text" }],
    ["a secret that is not a string", { credential: { secret: 12345 } }],
    ["a header name that is not a string", { authHeaderName: 5 }],
    ["a null header name", { authHeaderName: null }],
    ["a null credential", { credential: null }],
    ["a null secret", { credential: { secret: null } }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and rotates nothing", async (_n, overrides) => {
    const { post, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await post(credentialsPath(publicId(upstream.id)), bearerBody(overrides));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain(NEW_SECRET);
    expect(store.credentials).toHaveLength(1);
  });

  it.each([
    ["a newline", "line-one-credential\nline-two"],
    ["a carriage return", "line-one-credential\rline-two"],
    ["a leading space", " leading-space-credential"],
    ["a trailing space", "trailing-space-credential "],
    ["more than 4096 characters", "c".repeat(4097)],
  ])("returns 400 for a credential secret with %s and does not echo it", async (_n, value) => {
    const { post, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await post(
      credentialsPath(publicId(upstream.id)),
      bearerBody({ credential: { secret: value } }),
    );

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain(value.slice(0, 20));
    expect(store.credentials).toHaveLength(1);
  });

  it.each([
    ["auth type none with a credential", { authType: "none" }],
    ["bearer without a credential", { credential: undefined }],
    ["a custom header without a header name", { authType: "custom_header" }],
    ["a header name on a bearer upstream", { authHeaderName: "x-api-key" }],
    ["a forbidden header name", { authType: "custom_header", authHeaderName: "cookie" }],
    ["basic with a bearer-style secret", { authType: "basic" }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and rotates nothing", async (_n, overrides) => {
    const { post, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await post(credentialsPath(publicId(upstream.id)), bearerBody(overrides));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain(NEW_SECRET);
    expect(store.credentials).toHaveLength(1);
    expect(store.upstreams.get(upstream.id)?.authType).toBe("bearer");
  });

  it("returns 409 VF_CONFLICT for an archived upstream", async () => {
    const { post, grant, seed, archive, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    await archive(upstream.id);

    const response = await post(credentialsPath(publicId(upstream.id)), bearerBody());

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.credentials).toHaveLength(1);
  });

  it("rotates the credential and answers 201 with the next credential version", async () => {
    const { post, grant, seed, store } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await post(credentialsPath(publicId(upstream.id)), bearerBody());

    expect(response.statusCode).toBe(201);
    expect(bodyOf(response)["message"]).toBe("Credential rotated.");
    const data = dataOf(response);
    expect(keysOf(data)).toEqual(UPSTREAM_KEYS);
    expect(data).toMatchObject({
      id: publicId(upstream.id),
      authType: "bearer",
      credentialVersion: 2,
      credentialHint: "ABCD",
      version: 2,
    });
    expect(store.credentials).toHaveLength(2);
    expectNoCredentialMaterial(response);
  });

  it("rotates twice and counts the credential version up each time", async () => {
    const { post, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    await post(credentialsPath(publicId(upstream.id)), bearerBody());

    const response = await post(
      credentialsPath(publicId(upstream.id)),
      bearerBody({ credential: { secret: "sk-third-0123456789fedcbaEFGH" } }),
    );

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({ credentialVersion: 3, credentialHint: "EFGH" });
  });

  it("switches to a custom header with its header name", async () => {
    const { post, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await post(credentialsPath(publicId(upstream.id)), {
      authType: "custom_header",
      authHeaderName: "x-api-key",
      credential: { secret: NEW_SECRET },
    });

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({
      authType: "custom_header",
      authHeaderName: "x-api-key",
      credentialVersion: 2,
    });
    expectNoCredentialMaterial(response);
  });

  it("switches to basic auth and never returns the username or password", async () => {
    const { post, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();
    const password = "basic-pass-0123456789-QRST";

    const response = await post(credentialsPath(publicId(upstream.id)), {
      authType: "basic",
      credential: { username: "svc-user", password },
    });

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({ authType: "basic", credentialHint: "QRST" });
    expectNoCredentialMaterial(response, [SECRET, password, "svc-user"]);
  });

  it("switches to auth type none without a credential", async () => {
    const { post, grant, seed } = await setup();
    grant("manage_agents");
    const upstream = await seed();

    const response = await post(credentialsPath(publicId(upstream.id)), { authType: "none" });

    expect(response.statusCode).toBe(201);
    expect(dataOf(response)).toMatchObject({
      authType: "none",
      credentialVersion: null,
      credentialHint: null,
    });
    expectNoCredentialMaterial(response);
  });
});
