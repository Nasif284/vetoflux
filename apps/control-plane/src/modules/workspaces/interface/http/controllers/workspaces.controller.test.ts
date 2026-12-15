import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import {
  WORKSPACE_AUTHORIZER,
  WorkspaceAccessGuard,
} from "../../../../../shared/interface/http/guards/workspace-access.guard.ts";
import { CreateWorkspaceUseCase } from "../../../application/use-cases/workspaces/create-workspace.use-case.ts";
import { CREATE_WORKSPACE } from "../../../application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import { GetWorkspaceUseCase } from "../../../application/use-cases/workspaces/get-workspace.use-case.ts";
import { GET_WORKSPACE } from "../../../application/ports/use-cases/workspaces/get-workspace.use-case.port.ts";
import { ListMyWorkspacesUseCase } from "../../../application/use-cases/workspaces/list-my-workspaces.use-case.ts";
import { LIST_MY_WORKSPACES } from "../../../application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { encodeCursor } from "../pagination/cursor.ts";
import { WorkspacesController } from "./workspaces.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const OTHER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const AUTH = { authorization: "Bearer good-token" };
const WORKSPACES_PER_USER = 5;
const VALID_BODY = { slug: "acme-prod", name: "Acme Production" };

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

// The envelope's `data`: what the route answered, without `statusCode` and `message`.
function dataOf(response: LightMyRequestResponse): Record<string, unknown> {
  const data: unknown = bodyOf(response)["data"];
  if (typeof data !== "object" || data === null) {
    throw new Error("expected data to be an object");
  }
  return Object.fromEntries(Object.entries(data));
}

function bodyWithoutRequestId(response: LightMyRequestResponse): Record<string, unknown> {
  const body = bodyOf(response);
  const error: unknown = body["error"];
  if (typeof error !== "object" || error === null) {
    return body;
  }
  return {
    ...body,
    error: Object.fromEntries(Object.entries(error).filter(([key]) => key !== "requestId")),
  };
}

function itemsOf(response: LightMyRequestResponse): Record<string, unknown>[] {
  const items = dataOf(response)["items"];
  if (!Array.isArray(items)) {
    throw new Error("expected items to be an array");
  }
  return items.map(asRecord);
}

// A UUIDv7-looking id; a bigger `n` sorts later.
function workspaceUuid(n: number): string {
  return `0193a5e0-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const settings = { workspacesPerUser: WORKSPACES_PER_USER };
  const grants: { userId: string; workspaceId: string; action: string }[] = [];
  // The fake reads this same array on every call, so grants added later still count.
  const authorizer = new FakeWorkspaceAuthorizer(["read"], grants);

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {
        // Discard log lines: these tests check responses, not logs.
      },
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [WorkspacesController],
    providers: [
      {
        provide: CREATE_WORKSPACE,
        useValue: new CreateWorkspaceUseCase({ transaction, ids, clock, settings }),
      },
      { provide: LIST_MY_WORKSPACES, useValue: new ListMyWorkspacesUseCase({ transaction }) },
      { provide: GET_WORKSPACE, useValue: new GetWorkspaceUseCase({ transaction }) },
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(
          new Map([
            ["good-token", USER_ID],
            ["other-token", OTHER_USER_ID],
          ]),
        ),
      },
      { provide: WORKSPACE_AUTHORIZER, useValue: authorizer },
      { provide: APP_GUARD, useClass: AuthenticationGuard },
      { provide: APP_GUARD, useClass: WorkspaceAccessGuard },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
      { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;

  /** Seeds an active workspace and a membership for `userId`. */
  function addWorkspaceFor(n: number, userId: string, role: string): void {
    const workspace = Workspace.create({
      id: WorkspaceId.create(workspaceUuid(n)),
      slug: WorkspaceSlug.create(`acme-${String(n)}`),
      name: WorkspaceName.create(`Workspace ${String(n)}`),
      timeZone: TimeZone.create("UTC"),
      createdBy: UserId.create(userId),
      now: T0,
    });
    store.workspaces.set(workspace.id.value, workspace);
    const membership = Membership.restore({
      id: MembershipId.create(`0193a5e1-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`),
      workspaceId: workspace.id,
      userId: UserId.create(userId),
      role: Role.create(role),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
  }

  function grantRead(userId: string, n: number): void {
    grants.push({ userId, workspaceId: workspaceUuid(n), action: "read" });
  }

  return {
    nest: created,
    store,
    addWorkspaceFor,
    grantRead,
    post: (
      payload: Record<string, unknown>,
      headers: Record<string, string> = {},
    ): Promise<LightMyRequestResponse> =>
      created.inject({
        method: "POST",
        url: "/workspaces",
        headers: { ...AUTH, ...headers },
        payload,
      }),
    get: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url, headers }),
  };
}

function errorOf(response: { json(): unknown }): Record<string, unknown> {
  const body: unknown = response.json();
  const error: unknown =
    typeof body === "object" && body !== null
      ? Object.getOwnPropertyDescriptor(body, "error")?.value
      : undefined;
  if (typeof error !== "object" || error === null) {
    throw new Error("expected an error object");
  }
  return Object.fromEntries(Object.entries(error));
}

describe("POST /workspaces", () => {
  it("answers { statusCode: 201, message, data } with the created workspace in data", async () => {
    const { post } = await setup();

    const response = await post(VALID_BODY);

    expect(response.statusCode).toBe(201);
    expect(Object.keys(bodyOf(response)).sort()).toEqual(["data", "message", "statusCode"]);
    expect(bodyOf(response)["statusCode"]).toBe(201);
    expect(bodyOf(response)["message"]).toBe("Workspace created.");
    expect(dataOf(response)["slug"]).toBe("acme-prod");
  });

  it("returns 401 without a bearer token", async () => {
    const { nest, store } = await setup();

    const response = await nest.inject({ method: "POST", url: "/workspaces", payload: VALID_BODY });

    expect(response.statusCode).toBe(401);
    expect(store.isEmpty()).toBe(true);
  });

  it.each([
    ["status", { status: "suspended" }],
    ["created_by", { created_by: OTHER_USER_ID }],
    ["my_role", { my_role: "viewer" }],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an unknown field (%s) and writes nothing",
    async (_n, extra) => {
      const { post, store } = await setup();

      const response = await post({ ...VALID_BODY, ...extra });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.isEmpty()).toBe(true);
    },
  );

  it("returns 400 VF_VALIDATION_FAILED for an invalid slug", async () => {
    const { post, store } = await setup();

    const response = await post({ ...VALID_BODY, slug: "Not A Slug!" });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.isEmpty()).toBe(true);
  });

  it("returns 400 when the name is missing", async () => {
    const { post } = await setup();

    const response = await post({ slug: "acme-prod" });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("returns 409 VF_CONFLICT when the slug is taken", async () => {
    const { post, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, OTHER_USER_ID, "owner");

    const response = await post({ ...VALID_BODY, slug: "acme-1" });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
  });

  it.each([
    ["256 characters", "k".repeat(256)],
    ["empty", ""],
    ["a control character", "key\u00011"],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an Idempotency-Key that is %s and writes nothing",
    async (_n, key) => {
      const { post, store } = await setup();

      const response = await post(VALID_BODY, { "idempotency-key": key });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.isEmpty()).toBe(true);
    },
  );

  it("returns 409 VF_CONFLICT when the same Idempotency-Key comes with a different body", async () => {
    const { post, store } = await setup();
    await post(VALID_BODY, { "idempotency-key": "key-1" });

    const response = await post(
      { ...VALID_BODY, name: "Another Name" },
      { "idempotency-key": "key-1" },
    );

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.workspaces.size).toBe(1);
  });

  it("creates the workspace and answers 201 with the caller as owner", async () => {
    const { post, store } = await setup();

    const response = await post({ ...VALID_BODY, time_zone: "Europe/Berlin" });

    expect(response.statusCode).toBe(201);
    const body = dataOf(response);
    expect(body["id"]).toMatch(/^ws_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(body["slug"]).toBe("acme-prod");
    expect(body["name"]).toBe("Acme Production");
    expect(body["time_zone"]).toBe("Europe/Berlin");
    expect(body["my_role"]).toBe("owner");
    expect(body).not.toHaveProperty("created_by");
    expect(body).not.toHaveProperty("archived_at");
    expect(store.workspaces.size).toBe(1);
  });

  it("replays the first answer for the same Idempotency-Key and body, even with keys in another order", async () => {
    const { post, store } = await setup();
    const first = await post(
      { slug: "acme-prod", name: "Acme Production", time_zone: "UTC" },
      { "idempotency-key": "key-1" },
    );

    const second = await post(
      { time_zone: "UTC", name: "Acme Production", slug: "acme-prod" },
      { "idempotency-key": "key-1" },
    );

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(bodyWithoutRequestId(second)).toEqual(bodyWithoutRequestId(first));
    expect(store.workspaces.size).toBe(1);
  });
});

describe("GET /workspaces", () => {
  it("returns 401 without a bearer token", async () => {
    const { get } = await setup();

    const response = await get("/workspaces", {});

    expect(response.statusCode).toBe(401);
  });

  it.each([["0"], ["101"], ["abc"], ["1.5"]])(
    "returns 400 VF_VALIDATION_FAILED for limit=%s",
    async (limit) => {
      const { get } = await setup();

      const response = await get(`/workspaces?limit=${limit}`);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );

  it("returns 400 VF_VALIDATION_FAILED for an unknown query parameter", async () => {
    const { get } = await setup();

    const response = await get("/workspaces?sort=name");

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it.each([
    ["not base64url", "not-a-cursor!"],
    ["base64url of text that is not a UUID", Buffer.from("hello").toString("base64url")],
  ])("returns 400 VF_VALIDATION_FAILED for a cursor that is %s", async (_n, cursor) => {
    const { get } = await setup();

    const response = await get(`/workspaces?cursor=${cursor}`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("lists only the caller's workspaces", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, USER_ID, "owner");
    addWorkspaceFor(2, OTHER_USER_ID, "owner");

    const response = await get("/workspaces");

    expect(response.statusCode).toBe(200);
    expect(itemsOf(response).map((item) => item["id"])).toEqual([`ws_${workspaceUuid(1)}`]);
    expect(dataOf(response)["next_cursor"]).toBeNull();
  });

  it("pages with next_cursor: the first page has a cursor and the next page ends with null", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, USER_ID, "owner");
    addWorkspaceFor(2, USER_ID, "admin");

    const first = await get("/workspaces?limit=1");
    const cursor = dataOf(first)["next_cursor"];

    expect(first.statusCode).toBe(200);
    expect(itemsOf(first).map((item) => item["id"])).toEqual([`ws_${workspaceUuid(1)}`]);
    expect(cursor).toBe(encodeCursor(workspaceUuid(1)));

    const second = await get(`/workspaces?limit=1&cursor=${String(cursor)}`);

    expect(second.statusCode).toBe(200);
    expect(itemsOf(second).map((item) => item["id"])).toEqual([`ws_${workspaceUuid(2)}`]);
    expect(itemsOf(second)[0]?.["my_role"]).toBe("admin");
    expect(dataOf(second)["next_cursor"]).toBeNull();
  });
});

describe("GET /workspaces/:ws", () => {
  it("returns 401 without a bearer token", async () => {
    const { get } = await setup();

    const response = await get(`/workspaces/ws_${workspaceUuid(1)}`, {});

    expect(response.statusCode).toBe(401);
  });

  it.each([
    ["a short id", "ws_123"],
    ["a usr_ id", "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77"],
    ["no prefix", workspaceUuid(1)],
  ])("returns 404 for a malformed id (%s)", async (_n, id) => {
    const { get } = await setup();

    const response = await get(`/workspaces/${id}`);

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 VF_FORBIDDEN for a user who is not a member", async () => {
    const { get, addWorkspaceFor, grantRead } = await setup();
    addWorkspaceFor(1, OTHER_USER_ID, "owner");
    grantRead(OTHER_USER_ID, 1);

    const response = await get(`/workspaces/ws_${workspaceUuid(1)}`);

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
  });

  it("returns the workspace with the caller's role", async () => {
    const { get, addWorkspaceFor, grantRead } = await setup();
    addWorkspaceFor(1, OTHER_USER_ID, "owner");
    addWorkspaceFor(2, USER_ID, "viewer");
    grantRead(USER_ID, 2);

    const response = await get(`/workspaces/ws_${workspaceUuid(2)}`);

    expect(response.statusCode).toBe(200);
    const body = dataOf(response);
    expect(body["id"]).toBe(`ws_${workspaceUuid(2)}`);
    expect(body["slug"]).toBe("acme-2");
    expect(body["my_role"]).toBe("viewer");
    expect(body).not.toHaveProperty("created_by");
  });
});
