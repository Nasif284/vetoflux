import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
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
import { ChangeMemberRoleUseCase } from "../../../application/use-cases/members/change-member-role.use-case.ts";
import { CHANGE_MEMBER_ROLE } from "../../../application/ports/use-cases/members/change-member-role.use-case.port.ts";
import { ListMembersUseCase } from "../../../application/use-cases/members/list-members.use-case.ts";
import { LIST_MEMBERS } from "../../../application/ports/use-cases/members/list-members.use-case.port.ts";
import { RemoveMemberUseCase } from "../../../application/use-cases/members/remove-member.use-case.ts";
import { REMOVE_MEMBER } from "../../../application/ports/use-cases/members/remove-member.use-case.port.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { MembersController } from "./members.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const MEMBER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const THIRD_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99";
const AUTH = { authorization: "Bearer good-token" };
const WS = 1;
const OTHER_WS = 2;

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
  const data: unknown = bodyOf(response)["data"];
  if (typeof data !== "object" || data === null) {
    throw new Error("expected data to be an object");
  }
  return Object.fromEntries(Object.entries(data));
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

function wsPath(n: number): string {
  return `/workspaces/ws_${workspaceUuid(n)}/members`;
}

function memberPath(n: number): string {
  return `${wsPath(WS)}/mem_${membershipUuid(n)}`;
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const clock = new FixedClock(T0);
  const grants: { userId: string; workspaceId: string; action: string }[] = [];
  const authorizer = new FakeWorkspaceAuthorizer(["read", "manage_members"], grants);

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {
      },
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [MembersController],
    providers: [
      { provide: LIST_MEMBERS, useValue: new ListMembersUseCase({ transaction }) },
      {
        provide: CHANGE_MEMBER_ROLE,
        useValue: new ChangeMemberRoleUseCase({ transaction, clock }),
      },
      { provide: REMOVE_MEMBER, useValue: new RemoveMemberUseCase({ transaction, clock }) },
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
    invitedBy?: string;
  }): void {
    const membership = Membership.restore({
      id: MembershipId.create(membershipUuid(m.n)),
      workspaceId: WorkspaceId.create(workspaceUuid(m.ws)),
      userId: UserId.create(m.userId),
      role: Role.create(m.role),
      invitedBy: m.invitedBy === undefined ? null : UserId.create(m.invitedBy),
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
    transaction.repositories.memberProfiles.addProfile({
      userId: UserId.create(m.userId),
      email: EmailAddress.create(`user-${String(m.n)}@example.com`),
      displayName: `User ${String(m.n)}`,
    });
  }

  function grant(action: string): void {
    grants.push({ userId: USER_ID, workspaceId: workspaceUuid(WS), action });
  }

  function seedWorkspace(callerRole: string, memberRole: string): void {
    addWorkspace(WS);
    addMember({ n: 1, ws: WS, userId: USER_ID, role: callerRole });
    addMember({ n: 2, ws: WS, userId: MEMBER_USER_ID, role: memberRole });
  }

  function roleOf(n: number): string | undefined {
    return store.memberships.get(membershipUuid(n))?.role.value;
  }

  return {
    nest: created,
    store,
    addWorkspace,
    addMember,
    grant,
    seedWorkspace,
    roleOf,
    get: (url: string, headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url, headers }),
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

describe("GET /workspaces/:ws/members", () => {
  it("returns 401 without a bearer token", async () => {
    const { get } = await setup();

    const response = await get(wsPath(WS), {});

    expect(response.statusCode).toBe(401);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { get } = await setup();

    const response = await get("/workspaces/ws_123/members");

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller without the read grant", async () => {
    const { get, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");

    const response = await get(wsPath(WS));

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
  });

  it.each([["0"], ["101"], ["abc"], ["1.5"]])(
    "returns 400 VF_VALIDATION_FAILED for limit=%s",
    async (limit) => {
      const { get, grant, seedWorkspace } = await setup();
      seedWorkspace("owner", "viewer");
      grant("read");

      const response = await get(`${wsPath(WS)}?limit=${limit}`);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );

  it("returns 400 VF_VALIDATION_FAILED for an unknown query parameter", async () => {
    const { get, grant, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("read");

    const response = await get(`${wsPath(WS)}?role=owner`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it.each([
    ["zero", "0"],
    ["not digits", "abc"],
    ["above 10000", "10001"],
  ])("returns 400 VF_VALIDATION_FAILED for a page that is %s", async (_n, page) => {
    const { get, grant, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("read");

    const response = await get(`${wsPath(WS)}?page=${page}`);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("lists only the members of this workspace, with the public fields", async () => {
    const { get, grant, seedWorkspace, addWorkspace, addMember } = await setup();
    seedWorkspace("owner", "viewer");
    addWorkspace(OTHER_WS);
    addMember({ n: 3, ws: OTHER_WS, userId: THIRD_USER_ID, role: "owner" });
    grant("read");

    const response = await get(wsPath(WS));

    expect(response.statusCode).toBe(200);
    const items = itemsOf(response);
    expect(items.map((item) => item["id"])).toEqual([
      `mem_${membershipUuid(1)}`,
      `mem_${membershipUuid(2)}`,
    ]);
    expect(Object.keys(items[1] ?? {}).sort()).toEqual([
      "displayName",
      "email",
      "id",
      "invitedBy",
      "joinedAt",
      "role",
      "userId",
      "version",
    ]);
    expect(items[1]).toMatchObject({
      userId: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f88",
      email: "user-2@example.com",
      displayName: "User 2",
      role: "viewer",
      version: 1,
    });
    expect(metaOf(response)["totalPages"]).toBe(1);
  });

  it("gives invitedBy for an invited member and null for the creator", async () => {
    const { get, grant, addWorkspace, addMember } = await setup();
    addWorkspace(WS);
    addMember({ n: 1, ws: WS, userId: USER_ID, role: "owner" });
    addMember({ n: 2, ws: WS, userId: MEMBER_USER_ID, role: "viewer", invitedBy: USER_ID });
    grant("read");

    const items = itemsOf(await get(wsPath(WS)));

    expect(items[0]?.["invitedBy"]).toBeNull();
    expect(items[1]?.["invitedBy"]).toEqual({
      userId: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77",
      displayName: "User 1",
    });
  });

  it("pages with page numbers: meta gives the page, the limit and the totals", async () => {
    const { get, grant, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("read");

    const first = await get(`${wsPath(WS)}?limit=1`);

    expect(first.statusCode).toBe(200);
    expect(itemsOf(first).map((item) => item["id"])).toEqual([`mem_${membershipUuid(1)}`]);
    expect(metaOf(first)).toEqual({ page: 1, limit: 1, totalItems: 2, totalPages: 2 });

    const second = await get(`${wsPath(WS)}?limit=1&page=2`);

    expect(second.statusCode).toBe(200);
    expect(itemsOf(second).map((item) => item["id"])).toEqual([`mem_${membershipUuid(2)}`]);
    expect(metaOf(second)).toEqual({ page: 2, limit: 1, totalItems: 2, totalPages: 2 });
  });
});

describe("PATCH /workspaces/:ws/members/:memberId", () => {
  it("returns 401 without a bearer token", async () => {
    const { patch, roleOf, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");

    const response = await patch(memberPath(2), { role: "admin", version: 1 }, {});

    expect(response.statusCode).toBe(401);
    expect(roleOf(2)).toBe("viewer");
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { patch } = await setup();

    const response = await patch(`/workspaces/ws_123/members/mem_${membershipUuid(2)}`, {
      role: "admin",
      version: 1,
    });

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who only has the read grant, and changes nothing", async () => {
    const { patch, grant, roleOf, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("read");

    const response = await patch(memberPath(2), { role: "admin", version: 1 });

    expect(response.statusCode).toBe(403);
    expect(roleOf(2)).toBe("viewer");
  });

  it.each([
    ["a usr_ id", "usr_0193a5e17b1c7d2e8f3a4b5c6d7e8f02"],
    ["a bare UUID", membershipUuid(2)],
    ["a short id", "mem_123"],
  ])("returns 404 for a malformed member id (%s)", async (_n, id) => {
    const { patch, grant, roleOf, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await patch(`${wsPath(WS)}/${id}`, { role: "admin", version: 1 });

    expect(response.statusCode).toBe(404);
    expect(roleOf(2)).toBe("viewer");
  });

  it("returns 404 VF_NOT_FOUND for a member of another workspace", async () => {
    const { patch, grant, roleOf, seedWorkspace, addWorkspace, addMember } = await setup();
    seedWorkspace("owner", "viewer");
    addWorkspace(OTHER_WS);
    addMember({ n: 3, ws: OTHER_WS, userId: THIRD_USER_ID, role: "viewer" });
    grant("manage_members");

    const response = await patch(memberPath(3), { role: "admin", version: 1 });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(roleOf(3)).toBe("viewer");
  });

  it("returns 404 VF_NOT_FOUND for a member id that does not exist", async () => {
    const { patch, grant, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await patch(memberPath(9), { role: "admin", version: 1 });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns 409 VF_LAST_OWNER when the only owner is demoted", async () => {
    const { patch, grant, roleOf, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await patch(memberPath(1), { role: "admin", version: 1 });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_LAST_OWNER");
    expect(roleOf(1)).toBe("owner");
  });

  it("returns 403 VF_FORBIDDEN when an admin sets the role owner", async () => {
    const { patch, grant, roleOf, seedWorkspace, addMember } = await setup();
    seedWorkspace("admin", "viewer");
    addMember({ n: 3, ws: WS, userId: THIRD_USER_ID, role: "owner" });
    grant("manage_members");

    const response = await patch(memberPath(2), { role: "owner", version: 1 });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(roleOf(2)).toBe("viewer");
  });

  it("returns 409 VF_VERSION_CONFLICT for a stale version", async () => {
    const { patch, grant, roleOf, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await patch(memberPath(2), { role: "admin", version: 2 });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_VERSION_CONFLICT");
    expect(roleOf(2)).toBe("viewer");
  });

  it.each([
    ["an unknown role", { role: "superuser", version: 1 }],
    ["an unknown field (userId)", { role: "admin", version: 1, userId: MEMBER_USER_ID }],
    ["a version given as a string", { role: "admin", version: "1" }],
    ["a version of 0", { role: "admin", version: 0 }],
    ["a fractional version", { role: "admin", version: 1.5 }],
    ["a missing role", { version: 1 }],
    ["a missing version", { role: "admin" }],
  ])("returns 400 VF_VALIDATION_FAILED for %s and changes nothing", async (_n, body) => {
    const { patch, grant, roleOf, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await patch(memberPath(2), body);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(roleOf(2)).toBe("viewer");
  });

  it("changes the role and answers 200 with the bumped version", async () => {
    const { patch, grant, roleOf, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await patch(memberPath(2), { role: "admin", version: 1 });

    expect(response.statusCode).toBe(200);
    const body = dataOf(response);
    expect(
      Object.keys(body)
        .filter((key) => key !== "request_id")
        .sort(),
    ).toEqual(["id", "joinedAt", "role", "userId", "version"]);
    expect(body).toMatchObject({
      id: `mem_${membershipUuid(2)}`,
      userId: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f88",
      role: "admin",
      version: 2,
      joinedAt: "2026-12-08T10:00:00.000Z",
    });
    expect(roleOf(2)).toBe("admin");
  });
});

describe("DELETE /workspaces/:ws/members/:memberId", () => {
  it("returns 401 without a bearer token", async () => {
    const { del, store, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");

    const response = await del(memberPath(2), {});

    expect(response.statusCode).toBe(401);
    expect(store.memberships.has(membershipUuid(2))).toBe(true);
  });

  it("returns 404 for a malformed workspace id", async () => {
    const { del } = await setup();

    const response = await del(`/workspaces/ws_123/members/mem_${membershipUuid(2)}`);

    expect(response.statusCode).toBe(404);
  });

  it("returns 403 for a caller who only has the read grant, and removes nothing", async () => {
    const { del, grant, store, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("read");

    const response = await del(memberPath(2));

    expect(response.statusCode).toBe(403);
    expect(store.memberships.has(membershipUuid(2))).toBe(true);
  });

  it.each([
    ["a usr_ id", "usr_0193a5e17b1c7d2e8f3a4b5c6d7e8f02"],
    ["a bare UUID", membershipUuid(2)],
    ["a short id", "mem_123"],
  ])("returns 404 for a malformed member id (%s)", async (_n, id) => {
    const { del, grant, seedWorkspace, store } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await del(`${wsPath(WS)}/${id}`);

    expect(response.statusCode).toBe(404);
    expect(store.memberships.size).toBe(2);
  });

  it("returns 404 VF_NOT_FOUND for an unknown member", async () => {
    const { del, grant, seedWorkspace } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await del(memberPath(9));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
  });

  it("returns 404 VF_NOT_FOUND for a member of another workspace and removes nothing", async () => {
    const { del, grant, seedWorkspace, addWorkspace, addMember, store } = await setup();
    seedWorkspace("owner", "viewer");
    addWorkspace(OTHER_WS);
    addMember({ n: 3, ws: OTHER_WS, userId: THIRD_USER_ID, role: "viewer" });
    grant("manage_members");

    const response = await del(memberPath(3));

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(store.memberships.has(membershipUuid(3))).toBe(true);
  });

  it("returns 409 VF_LAST_OWNER when the only owner is removed", async () => {
    const { del, grant, seedWorkspace, store } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await del(memberPath(1));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_LAST_OWNER");
    expect(store.memberships.has(membershipUuid(1))).toBe(true);
  });

  it("removes the member and answers 200 with only a status and message", async () => {
    const { del, grant, seedWorkspace, store } = await setup();
    seedWorkspace("owner", "viewer");
    grant("manage_members");

    const response = await del(memberPath(2));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ statusCode: 200, message: "Member removed." });
    expect(store.memberships.has(membershipUuid(2))).toBe(false);
    expect(store.memberships.has(membershipUuid(1))).toBe(true);
  });
});
