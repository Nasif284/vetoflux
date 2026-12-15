import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryUserDirectory } from "../../../../../../test/fakes/workspaces/services/in-memory-user-directory.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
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
import { CancelInviteUseCase } from "../../../application/use-cases/invites/cancel-invite.use-case.ts";
import { CANCEL_INVITE } from "../../../application/ports/use-cases/invites/cancel-invite.use-case.port.ts";
import { CreateInviteUseCase } from "../../../application/use-cases/invites/create-invite.use-case.ts";
import { CREATE_INVITE } from "../../../application/ports/use-cases/invites/create-invite.use-case.port.ts";
import { ListInvitesUseCase } from "../../../application/use-cases/invites/list-invites.use-case.ts";
import { LIST_INVITES } from "../../../application/ports/use-cases/invites/list-invites.use-case.port.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { InvitesController } from "./invites.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const MEMBER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;
const NEW_EMAIL = "new.person@example.com";
const VALID_BODY = { email: NEW_EMAIL, role: "viewer" };
const SETTINGS = {
  dashboardOrigin: "https://app.vetoflux.test",
  invitePath: "/invite",
  inviteLimitPerHour: 20,
};
const RESPONSE_KEYS = ["created_at", "created_by", "email", "expired", "expires_at", "id", "role"];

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
  const items = bodyOf(response)["data"];
  if (!Array.isArray(items)) {
    throw new Error("expected items to be an array");
  }
  return items.map(asRecord);
}

function metaOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(bodyOf(response)["meta"]);
}

function workspaceUuid(n: number): string {
  return `0193a5e0-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function membershipUuid(n: number): string {
  return `0193a5e1-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

// Invite ids sort by `n`.
function inviteUuid(n: number): string {
  return `0193a5e3-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function wsPath(n: number): string {
  return `/workspaces/ws_${workspaceUuid(n)}/invites`;
}

function invitePath(n: number): string {
  return `${wsPath(WS)}/inv_${inviteUuid(n)}`;
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(T0);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const users = new InMemoryUserDirectory();
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const grants: { userId: string; workspaceId: string; action: string }[] = [];
  // The fake reads this same array on every call, so grants added later still count.
  const authorizer = new FakeWorkspaceAuthorizer(["read", "manage_members"], grants);
  users.add({
    userId: UserId.create(USER_ID),
    email: EmailAddress.create("owner@example.com"),
    displayName: "Olive Owner",
  });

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
    controllers: [InvitesController],
    providers: [
      { provide: LIST_INVITES, useValue: new ListInvitesUseCase({ transaction, clock }) },
      {
        provide: CREATE_INVITE,
        useValue: new CreateInviteUseCase({
          transaction,
          users,
          tokens,
          ids,
          clock,
          settings: SETTINGS,
        }),
      },
      { provide: CANCEL_INVITE, useValue: new CancelInviteUseCase({ transaction, clock }) },
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(new Map([["good-token", USER_ID]])),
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

  function addWorkspace(n: number): void {
    const workspace = Workspace.create({
      id: WorkspaceId.create(workspaceUuid(n)),
      slug: WorkspaceSlug.create(`acme-${String(n)}`),
      name: WorkspaceName.create(`Workspace ${String(n)}`),
      timeZone: TimeZone.create("UTC"),
      createdBy: UserId.create(USER_ID),
      now: T0,
    });
    store.workspaces.set(workspace.id.value, workspace);
  }

  function addMember(m: {
    n: number;
    ws: number;
    userId: string;
    role: string;
    email: string;
  }): void {
    const membership = Membership.restore({
      id: MembershipId.create(membershipUuid(m.n)),
      workspaceId: WorkspaceId.create(workspaceUuid(m.ws)),
      userId: UserId.create(m.userId),
      role: Role.create(m.role),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
    transaction.repositories.memberProfiles.addProfile({
      userId: UserId.create(m.userId),
      email: EmailAddress.create(m.email),
      displayName: `User ${String(m.n)}`,
    });
  }

  function addInvite(options: {
    n: number;
    ws?: number;
    email?: string;
    acceptedAt?: Date | null;
    expiresAt?: Date;
  }): void {
    const issued = tokens.create();
    const acceptedAt = options.acceptedAt ?? null;
    const invite = Invite.restore({
      id: InviteId.create(inviteUuid(options.n)),
      workspaceId: WorkspaceId.create(workspaceUuid(options.ws ?? WS)),
      email: EmailAddress.create(options.email ?? `invitee-${String(options.n)}@example.com`),
      role: InviteRole.create("viewer"),
      tokenHash: issued.hash,
      createdBy: UserId.create(USER_ID),
      createdAt: T0,
      expiresAt: options.expiresAt ?? new Date("2026-12-15T10:00:00Z"),
      acceptedAt,
      acceptedBy: acceptedAt === null ? null : UserId.create(MEMBER_USER_ID),
    });
    store.invites.set(invite.id.value, invite);
  }

  function grant(...actions: string[]): void {
    for (const action of actions) {
      grants.push({ userId: USER_ID, workspaceId: workspaceUuid(WS), action });
    }
  }

  /** Workspace 1 with the caller as its owner. */
  function seedWorkspace(): void {
    addWorkspace(WS);
    addMember({ n: 1, ws: WS, userId: USER_ID, role: "owner", email: "owner@example.com" });
  }

  /** Seeded and granted both actions: the common case. */
  function seedManager(): void {
    seedWorkspace();
    grant("read", "manage_members");
  }

  return {
    store,
    addWorkspace,
    addMember,
    addInvite,
    grant,
    seedWorkspace,
    seedManager,
    get: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url, headers }),
    post: (
      payload: Record<string, unknown>,
      headers: Record<string, string> = {},
      url: string = wsPath(WS),
    ): Promise<LightMyRequestResponse> =>
      created.inject({ method: "POST", url, headers: { ...AUTH, ...headers }, payload }),
    postWithoutAuth: (payload: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      created.inject({ method: "POST", url: wsPath(WS), payload }),
    del: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "DELETE", url, headers }),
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

describe("GET /workspaces/:ws/invites", () => {
  it("returns 401 without a bearer token", async () => {
    const { get } = await setup();

    const response = await get(wsPath(WS), {});

    expect(response.statusCode).toBe(401);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { get } = await setup();

    const response = await get("/workspaces/ws_123/invites");

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who may only read (a viewer cannot list invites)", async () => {
    const { get, seedWorkspace, grant, addInvite } = await setup();
    seedWorkspace();
    grant("read");
    addInvite({ n: 1 });

    const response = await get(wsPath(WS));

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(response.body).not.toContain("invitee-1@example.com");
  });

  it.each([["0"], ["101"], ["abc"]])(
    "returns 400 VF_VALIDATION_FAILED for limit=%s",
    async (limit) => {
      const { get, seedManager } = await setup();
      seedManager();

      const response = await get(`${wsPath(WS)}?limit=${limit}`);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );

  it.each([["status=accepted"], ["status=all"], ["role=owner"]])(
    "returns 400 VF_VALIDATION_FAILED for the query %s",
    async (query) => {
      const { get, seedManager } = await setup();
      seedManager();

      const response = await get(`${wsPath(WS)}?${query}`);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );

  it.each([
    ["zero", "0"],
    ["not digits", "abc"],
    ["above 10000", "10001"],
  ])("returns 400 VF_VALIDATION_FAILED for a page that is %s", async (_n, page) => {
    const { get, seedManager } = await setup();
    seedManager();

    const response = await get(`${wsPath(WS)}?page=${page}`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it.each([[""], ["?status=open"]])(
    "lists only the open invites of this workspace with the query %j",
    async (query) => {
      const { get, seedManager, addWorkspace, addInvite } = await setup();
      seedManager();
      addWorkspace(OTHER_WS);
      addInvite({ n: 1 });
      addInvite({ n: 2, acceptedAt: T0 });
      addInvite({ n: 3, ws: OTHER_WS });

      const response = await get(`${wsPath(WS)}${query}`);

      expect(response.statusCode).toBe(200);
      const items = itemsOf(response);
      expect(items.map((item) => item["id"])).toEqual([`inv_${inviteUuid(1)}`]);
      expect(Object.keys(items[0] ?? {}).sort()).toEqual(RESPONSE_KEYS);
      expect(items[0]).toMatchObject({
        email: "invitee-1@example.com",
        role: "viewer",
        expired: false,
        created_by: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77",
      });
      expect(metaOf(response)["totalPages"]).toBe(1);
      expect(response.body).not.toMatch(/token|hash/i);
    },
  );

  it("marks an invite past its expiry as expired", async () => {
    const { get, seedManager, addInvite } = await setup();
    seedManager();
    addInvite({ n: 1, expiresAt: new Date("2026-12-08T09:00:00Z") });

    const response = await get(wsPath(WS));

    expect(itemsOf(response)[0]?.["expired"]).toBe(true);
  });

  it("pages with page numbers: meta gives the page, the limit and the totals", async () => {
    const { get, seedManager, addInvite } = await setup();
    seedManager();
    addInvite({ n: 1 });
    addInvite({ n: 2 });

    const first = await get(`${wsPath(WS)}?limit=1`);

    expect(first.statusCode).toBe(200);
    expect(itemsOf(first).map((item) => item["id"])).toEqual([`inv_${inviteUuid(1)}`]);
    expect(metaOf(first)).toEqual({ page: 1, limit: 1, totalItems: 2, totalPages: 2 });

    const second = await get(`${wsPath(WS)}?limit=1&page=2`);

    expect(second.statusCode).toBe(200);
    expect(itemsOf(second).map((item) => item["id"])).toEqual([`inv_${inviteUuid(2)}`]);
    expect(metaOf(second)).toEqual({ page: 2, limit: 1, totalItems: 2, totalPages: 2 });
  });
});

describe("POST /workspaces/:ws/invites", () => {
  it("returns 401 without a bearer token", async () => {
    const { postWithoutAuth, seedManager, store } = await setup();
    seedManager();

    const response = await postWithoutAuth(VALID_BODY);

    expect(response.statusCode).toBe(401);
    expect(store.invites.size).toBe(0);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { post } = await setup();

    const response = await post(VALID_BODY, {}, "/workspaces/ws_123/invites");

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who may only read (a viewer cannot create invites)", async () => {
    const { post, seedWorkspace, grant, store } = await setup();
    seedWorkspace();
    grant("read");

    const response = await post(VALID_BODY);

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(store.invites.size).toBe(0);
    expect(store.inviteEmails).toHaveLength(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for the role owner and writes nothing", async () => {
    const { post, seedManager, store } = await setup();
    seedManager();

    const response = await post({ email: NEW_EMAIL, role: "owner" });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.invites.size).toBe(0);
    expect(store.inviteEmails).toHaveLength(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for a malformed email and writes nothing", async () => {
    const { post, seedManager, store } = await setup();
    seedManager();

    const response = await post({ email: "not-an-email", role: "viewer" });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.invites.size).toBe(0);
  });

  it.each([
    ["token", { token: "opaque-token-1" }],
    ["workspace_id", { workspace_id: `ws_${workspaceUuid(OTHER_WS)}` }],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an unknown field (%s) and writes nothing",
    async (_n, extra) => {
      const { post, seedManager, store } = await setup();
      seedManager();

      const response = await post({ ...VALID_BODY, ...extra });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.invites.size).toBe(0);
      expect(store.inviteEmails).toHaveLength(0);
    },
  );

  it("returns 409 VF_CONFLICT when an unexpired open invite exists for the email", async () => {
    const { post, seedManager, addInvite, store } = await setup();
    seedManager();
    addInvite({ n: 1, email: NEW_EMAIL });

    const response = await post(VALID_BODY);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.invites.size).toBe(1);
    expect(store.inviteEmails).toHaveLength(0);
  });

  it("returns 409 VF_CONFLICT when the email already belongs to a member", async () => {
    const { post, seedManager, addMember, store } = await setup();
    seedManager();
    addMember({ n: 2, ws: WS, userId: MEMBER_USER_ID, role: "viewer", email: NEW_EMAIL });

    const response = await post(VALID_BODY);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.invites.size).toBe(0);
    expect(store.inviteEmails).toHaveLength(0);
  });

  it.each([
    ["256 characters", "k".repeat(256)],
    ["empty", ""],
    ["a control character", "key\u00011"],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an Idempotency-Key that is %s and writes nothing",
    async (_n, key) => {
      const { post, seedManager, store } = await setup();
      seedManager();

      const response = await post(VALID_BODY, { "idempotency-key": key });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.invites.size).toBe(0);
      expect(store.inviteEmails).toHaveLength(0);
      expect(store.idempotencyKeys.size).toBe(0);
    },
  );

  it("returns 409 VF_CONFLICT when the same Idempotency-Key comes with a different body and writes nothing more", async () => {
    const { post, seedManager, store } = await setup();
    seedManager();
    await post(VALID_BODY, { "idempotency-key": "key-1" });

    const response = await post(
      { email: "another.person@example.com", role: "viewer" },
      { "idempotency-key": "key-1" },
    );

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.invites.size).toBe(1);
    expect(store.inviteEmails).toHaveLength(1);
  });

  it("creates the invite, answers 201 without any token, and queues one email", async () => {
    const { post, seedManager, store } = await setup();
    seedManager();

    const response = await post({ email: NEW_EMAIL, role: "approver" });

    expect(response.statusCode).toBe(201);
    const body = dataOf(response);
    expect(
      Object.keys(body)
        .filter((key) => key !== "request_id")
        .sort(),
    ).toEqual(RESPONSE_KEYS);
    expect(body["id"]).toMatch(
      /^inv_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(body).toMatchObject({
      email: NEW_EMAIL,
      role: "approver",
      expired: false,
      created_by: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77",
    });
    expect(store.invites.size).toBe(1);
    expect(store.inviteEmails).toHaveLength(1);
    // Security: the token goes only into the email, never into the response.
    const queued = store.inviteEmails[0];
    const link = queued?.email.inviteUrl ?? "";
    const token = decodeURIComponent(link.split("#token=")[1] ?? "");
    expect(token).not.toBe("");
    expect(response.body).not.toContain(token);
    expect(response.body).not.toContain(link);
    expect(response.body).not.toMatch(/token|link|url|hash/i);
  });

  it("replays the first answer for the same Idempotency-Key and body, with one invite and one email", async () => {
    const { post, seedManager, store } = await setup();
    seedManager();
    const first = await post({ email: NEW_EMAIL, role: "viewer" }, { "idempotency-key": "key-1" });

    const second = await post({ role: "viewer", email: NEW_EMAIL }, { "idempotency-key": "key-1" });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(bodyWithoutRequestId(second)).toEqual(bodyWithoutRequestId(first));
    expect(store.invites.size).toBe(1);
    expect(store.inviteEmails).toHaveLength(1);
  });
});

describe("DELETE /workspaces/:ws/invites/:invite_id", () => {
  it("returns 401 without a bearer token", async () => {
    const { del, seedManager, addInvite, store } = await setup();
    seedManager();
    addInvite({ n: 1 });

    const response = await del(invitePath(1), {});

    expect(response.statusCode).toBe(401);
    expect(store.invites.size).toBe(1);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { del } = await setup();

    const response = await del(`/workspaces/ws_123/invites/inv_${inviteUuid(1)}`);

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who may only read (a viewer cannot cancel invites)", async () => {
    const { del, seedWorkspace, grant, addInvite, store } = await setup();
    seedWorkspace();
    grant("read");
    addInvite({ n: 1 });

    const response = await del(invitePath(1));

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(store.invites.size).toBe(1);
  });

  it.each([
    ["a mem_ id", `mem_${inviteUuid(1)}`],
    ["a bare UUID", inviteUuid(1)],
    ["a short id", "inv_123"],
  ])("returns 404 for %s and keeps the invite", async (_n, id) => {
    const { del, seedManager, addInvite, store } = await setup();
    seedManager();
    addInvite({ n: 1 });

    const response = await del(`${wsPath(WS)}/${id}`);

    expect(response.statusCode).toBe(404);
    expect(store.invites.size).toBe(1);
  });

  it("returns 404 for an unknown invite", async () => {
    const { del, seedManager } = await setup();
    seedManager();

    const response = await del(invitePath(9));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns 404 for an invite of another workspace and keeps it", async () => {
    const { del, seedManager, addWorkspace, addInvite, store } = await setup();
    seedManager();
    addWorkspace(OTHER_WS);
    addInvite({ n: 1, ws: OTHER_WS });

    const response = await del(invitePath(1));

    expect(response.statusCode).toBe(404);
    expect(store.invites.size).toBe(1);
  });

  it("returns 409 VF_CONFLICT for an accepted invite and keeps it", async () => {
    const { del, seedManager, addInvite, store } = await setup();
    seedManager();
    addInvite({ n: 1, acceptedAt: T0 });

    const response = await del(invitePath(1));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(store.invites.size).toBe(1);
  });

  it("cancels an open invite and answers 200 with only a status and message", async () => {
    const { del, seedManager, addInvite, store } = await setup();
    seedManager();
    addInvite({ n: 1 });

    const response = await del(invitePath(1));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ statusCode: 200, message: "Invite cancelled." });
    expect(store.invites.size).toBe(0);
  });
});
