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
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import {
  WORKSPACE_AUTHORIZER,
  WorkspaceAccessGuard,
} from "../../../../../shared/interface/http/guards/workspace-access.guard.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { ACCEPT_MY_INVITE } from "../../../application/ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";
import { LIST_MY_INVITES } from "../../../application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { RedeemInviteUseCase } from "../../../application/use-cases/invites/redeem-invite.use-case.ts";
import { AcceptMyInviteUseCase } from "../../../application/use-cases/my-invites/accept-my-invite.use-case.ts";
import { ListMyInvitesUseCase } from "../../../application/use-cases/my-invites/list-my-invites.use-case.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { MyInvitesController } from "./my-invites.controller.ts";

const NOW = new Date("2026-12-09T08:30:00Z");
const T0 = new Date("2026-12-08T10:00:00Z");
const WORKSPACE_UUID = "0193a5e0-7b1c-7d2e-8f3a-000000000001";
const INVITER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const CALLER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const OTHER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99";
const CALLER_EMAIL = "invitee@example.com";
const OTHER_EMAIL = "someone-else@example.com";
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-000000000001";
const OTHER_INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-000000000002";
const UNKNOWN_UUID = "0193a5e3-7b1c-7d2e-8f3a-0000000000ff";
const AUTH = { authorization: "Bearer good-token" };
const BASE_URL = "/me/invites";

type LightMyRequestResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

function objectOf(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error(`expected ${what} to be an object`);
  }
  return Object.fromEntries(Object.entries(value));
}

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  return objectOf(response.json(), "body");
}

function dataOf(response: LightMyRequestResponse): Record<string, unknown> {
  return objectOf(bodyOf(response)["data"], "data");
}

function itemsOf(response: LightMyRequestResponse): Record<string, unknown>[] {
  const data = bodyOf(response)["data"];
  if (!Array.isArray(data)) {
    throw new Error("expected data to be an array");
  }
  return data.map((item) => objectOf(item, "item"));
}

function errorOf(response: LightMyRequestResponse): Record<string, unknown> {
  return objectOf(bodyOf(response)["error"], "error");
}

// Two 404s must match in everything except the per-request id.
function withoutRequestId(response: LightMyRequestResponse): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(errorOf(response)).filter(
      ([key]) => key !== "requestId" && key !== "request_id",
    ),
  );
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const users = new InMemoryUserDirectory();
  const hashes = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();

  function addProfile(userId: string, email: string, displayName: string): void {
    const profile = {
      userId: UserId.create(userId),
      email: EmailAddress.create(email),
      displayName,
    };
    users.add(profile);
    transaction.repositories.myInvites.addProfile(profile);
  }
  addProfile(CALLER_ID, CALLER_EMAIL, "Ivy Invitee");
  addProfile(OTHER_USER_ID, OTHER_EMAIL, "Sam Someone");
  addProfile(INVITER_ID, "inviter@example.com", "Ida Inviter");

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [MyInvitesController],
    providers: [
      { provide: LIST_MY_INVITES, useValue: new ListMyInvitesUseCase({ transaction }) },
      {
        provide: ACCEPT_MY_INVITE,
        useValue: new AcceptMyInviteUseCase({
          transaction,
          users,
          clock,
          redeemInvite: new RedeemInviteUseCase({ ids }),
        }),
      },
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(
          new Map([
            ["good-token", CALLER_ID],
            ["other-token", OTHER_USER_ID],
          ]),
        ),
      },
      { provide: WORKSPACE_AUTHORIZER, useValue: new FakeWorkspaceAuthorizer(["read"], []) },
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

  const workspace = Workspace.create({
    id: WorkspaceId.create(WORKSPACE_UUID),
    slug: WorkspaceSlug.create("acme"),
    name: WorkspaceName.create("Acme"),
    timeZone: TimeZone.create("UTC"),
    createdBy: UserId.create(INVITER_ID),
    now: T0,
  });
  store.workspaces.set(workspace.id.value, workspace);

  function addInvite(
    options: { id?: string; email?: string; role?: string; expiresAt?: Date } = {},
  ): void {
    const invite = Invite.restore({
      id: InviteId.create(options.id ?? INVITE_UUID),
      workspaceId: workspace.id,
      email: EmailAddress.create(options.email ?? CALLER_EMAIL),
      role: InviteRole.create(options.role ?? "approver"),
      tokenHash: hashes.create().hash,
      createdBy: UserId.create(INVITER_ID),
      createdAt: T0,
      expiresAt: options.expiresAt ?? new Date("2026-12-15T10:00:00Z"),
      acceptedAt: null,
      acceptedBy: null,
    });
    store.invites.set(invite.id.value, invite);
  }

  function addInviterMembership(): void {
    const membership = Membership.restore({
      id: MembershipId.create("0193a5e0-7b1c-7d2e-8f3a-00000000aaaa"),
      workspaceId: workspace.id,
      userId: UserId.create(INVITER_ID),
      role: Role.create("owner"),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
  }

  function isMember(userId: string): boolean {
    return [...store.memberships.values()].some((m) => m.userId.value === userId);
  }

  return {
    store,
    addInvite,
    addInviterMembership,
    isMember,
    list: (query = "", headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url: `${BASE_URL}${query}`, headers }),
    accept: (
      inviteId: string,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> =>
      created.inject({ method: "POST", url: `${BASE_URL}/${inviteId}/accept`, headers }),
  };
}

describe("GET /me/invites", () => {
  it("GET /me/invites and POST /me/invites/:id/accept return 401 without an access token", async () => {
    const { list, accept, addInvite, store } = await setup();
    addInvite();

    const listed = await list("", {});
    const accepted = await accept(`inv_${INVITE_UUID}`, {});

    expect(listed.statusCode).toBe(401);
    expect(accepted.statusCode).toBe(401);
    expect(store.memberships.size).toBe(0);
  });

  it("lists the caller's invites with meta and the wire shape", async () => {
    const { list, addInvite, addInviterMembership } = await setup();
    addInviterMembership();
    addInvite({ role: "approver" });

    const response = await list();

    expect(response.statusCode).toBe(200);
    const items = itemsOf(response);
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      id: `inv_${INVITE_UUID}`,
      workspaceName: "Acme",
      inviterDisplayName: "Ida Inviter",
      role: "approver",
      expiresAt: "2026-12-15T10:00:00.000Z",
    });
    expect(bodyOf(response)["meta"]).toMatchObject({ page: 1, totalItems: 1 });
    expect(bodyOf(response)["message"]).toBe("Invites retrieved.");
    expect(response.body).not.toContain(WORKSPACE_UUID);
  });

  it("GET /me/invites never shows another user's invites", async () => {
    const { list, addInvite } = await setup();
    addInvite({ id: INVITE_UUID, email: CALLER_EMAIL });
    addInvite({ id: OTHER_INVITE_UUID, email: OTHER_EMAIL });

    const response = await list();

    expect(itemsOf(response).map((item) => item["id"])).toEqual([`inv_${INVITE_UUID}`]);
    expect(response.body).not.toContain(OTHER_INVITE_UUID);
    expect(bodyOf(response)["meta"]).toMatchObject({ totalItems: 1 });
  });

  it.each([["?page=abc"], ["?page=0x1"], ["?limit=-1"], ["?limit=xyz"], ["?page=123456"]])(
    "returns 400 VF_VALIDATION_FAILED for a bad page or limit (%s)",
    async (query) => {
      const { list } = await setup();

      const response = await list(query);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    },
  );
});

describe("POST /me/invites/:inviteId/accept", () => {
  it("adds the membership with the invite's role and answers 200 with workspaceId and role", async () => {
    const { accept, addInvite, isMember, store } = await setup();
    addInvite({ role: "approver" });

    const response = await accept(`inv_${INVITE_UUID}`);

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Invite accepted.");
    const data = dataOf(response);
    expect(
      Object.keys(data)
        .filter((key) => key !== "request_id")
        .sort(),
    ).toEqual(["role", "workspaceId"]);
    expect(data).toMatchObject({ workspaceId: `ws_${WORKSPACE_UUID}`, role: "approver" });
    expect(isMember(CALLER_ID)).toBe(true);
    expect([...store.memberships.values()][0]?.role.value).toBe("approver");
  });

  it("POST /me/invites/:id/accept for another email's invite returns 404 identical to an unknown id; a malformed id returns 404", async () => {
    const { accept, addInvite, store } = await setup();
    addInvite({ email: OTHER_EMAIL });

    const otherEmail = await accept(`inv_${INVITE_UUID}`);
    const unknown = await accept(`inv_${UNKNOWN_UUID}`);
    const malformed = await accept("not-an-invite-id");
    const bareUuid = await accept(INVITE_UUID);

    for (const response of [otherEmail, unknown, malformed, bareUuid]) {
      expect(response.statusCode).toBe(404);
      expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
      expect(withoutRequestId(response)).toEqual(withoutRequestId(otherEmail));
    }
    expect(store.memberships.size).toBe(0);
  });

  it("returns 410 VF_INVITE_EXPIRED for an expired invite and adds no membership", async () => {
    const { accept, addInvite, store } = await setup();
    addInvite({ expiresAt: new Date("2026-12-09T08:00:00Z") });

    const response = await accept(`inv_${INVITE_UUID}`);

    expect(response.statusCode).toBe(410);
    expect(errorOf(response)["code"]).toBe("VF_INVITE_EXPIRED");
    expect(store.memberships.size).toBe(0);
  });
});
