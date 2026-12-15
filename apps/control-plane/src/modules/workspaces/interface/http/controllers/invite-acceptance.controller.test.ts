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
import { AcceptInviteUseCase } from "../../../application/use-cases/invites/accept-invite.use-case.ts";
import { ACCEPT_INVITE } from "../../../application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { InviteAcceptanceController } from "./invite-acceptance.controller.ts";

const NOW = new Date("2026-12-09T08:30:00Z");
const T0 = new Date("2026-12-08T10:00:00Z");
const WORKSPACE_UUID = "0193a5e0-7b1c-7d2e-8f3a-000000000001";
const INVITER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const ACCEPTER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const OTHER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99";
const INVITED_EMAIL = "invitee@example.com";
const OTHER_EMAIL = "someone-else@example.com";
const AUTH = { authorization: "Bearer good-token" };
const OTHER_AUTH = { authorization: "Bearer other-token" };
const URL = "/invites/accept";

type LightMyRequestResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  const value: unknown = response.json();
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

// The envelope's `data`: what the route answered, without `statusCode` and `message`.
function dataOf(response: LightMyRequestResponse): Record<string, unknown> {
  const data: unknown = bodyOf(response)["data"];
  if (typeof data !== "object" || data === null) {
    throw new Error("expected data to be an object");
  }
  return Object.fromEntries(Object.entries(data));
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const users = new InMemoryUserDirectory();
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  // No workspace grants at all: accepting is for a signed-in user who is not a member yet.
  const authorizer = new FakeWorkspaceAuthorizer(["read", "manage_members"], []);
  users.add({
    userId: UserId.create(ACCEPTER_ID),
    email: EmailAddress.create(INVITED_EMAIL),
    displayName: "Ivy Invitee",
  });
  users.add({
    userId: UserId.create(OTHER_USER_ID),
    email: EmailAddress.create(OTHER_EMAIL),
    displayName: "Sam Someone",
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
    controllers: [InviteAcceptanceController],
    providers: [
      {
        provide: ACCEPT_INVITE,
        useValue: new AcceptInviteUseCase({ transaction, users, tokens, ids, clock }),
      },
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(
          new Map([
            ["good-token", ACCEPTER_ID],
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

  const workspace = Workspace.create({
    id: WorkspaceId.create(WORKSPACE_UUID),
    slug: WorkspaceSlug.create("acme"),
    name: WorkspaceName.create("Acme"),
    timeZone: TimeZone.create("UTC"),
    createdBy: UserId.create(INVITER_ID),
    now: T0,
  });
  store.workspaces.set(workspace.id.value, workspace);

  /** Stores an open invite for the invited email and returns the token its link would carry. */
  function addInvite(options: { role?: string; expiresAt?: Date } = {}): string {
    const issued = tokens.create();
    const invite = Invite.restore({
      id: InviteId.create("0193a5e3-7b1c-7d2e-8f3a-000000000001"),
      workspaceId: workspace.id,
      email: EmailAddress.create(INVITED_EMAIL),
      role: InviteRole.create(options.role ?? "approver"),
      tokenHash: issued.hash,
      createdBy: UserId.create(INVITER_ID),
      createdAt: T0,
      expiresAt: options.expiresAt ?? new Date("2026-12-15T10:00:00Z"),
      acceptedAt: null,
      acceptedBy: null,
    });
    store.invites.set(invite.id.value, invite);
    return issued.value;
  }

  function isMember(userId: string): boolean {
    return [...store.memberships.values()].some((m) => m.userId.value === userId);
  }

  return {
    store,
    addInvite,
    isMember,
    accept: (
      payload: Record<string, unknown>,
      headers: Record<string, string> = AUTH,
    ): Promise<LightMyRequestResponse> =>
      created.inject({ method: "POST", url: URL, headers, payload }),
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

describe("POST /invites/accept", () => {
  it("returns 401 without a bearer token and does not use the invite", async () => {
    const { accept, addInvite, store } = await setup();
    const token = addInvite();

    const response = await accept({ token }, {});

    expect(response.statusCode).toBe(401);
    expect(store.memberships.size).toBe(0);
  });

  it("returns 400 VF_TOKEN_INVALID for a token that was never issued", async () => {
    const { accept, addInvite, store } = await setup();
    addInvite();

    const response = await accept({ token: "never-issued" });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_TOKEN_INVALID");
    expect(store.memberships.size).toBe(0);
  });

  it("returns 400 VF_VALIDATION_FAILED for a token over 43 characters", async () => {
    const { accept, store } = await setup();

    const response = await accept({ token: "t".repeat(44) });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.memberships.size).toBe(0);
  });

  it("returns 400 VF_VALIDATION_FAILED when the token is missing", async () => {
    const { accept } = await setup();

    const response = await accept({});

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it.each([
    ["role", { role: "admin" }],
    ["workspace_id", { workspace_id: `ws_${WORKSPACE_UUID}` }],
  ])(
    "returns 400 VF_VALIDATION_FAILED for an unknown field (%s) and does not use the invite",
    async (_n, extra) => {
      const { accept, addInvite, store } = await setup();
      const token = addInvite();

      const response = await accept({ token, ...extra });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(store.memberships.size).toBe(0);
    },
  );

  it("returns 410 VF_INVITE_EXPIRED for an expired invite and adds no membership", async () => {
    const { accept, addInvite, store } = await setup();
    const token = addInvite({ expiresAt: new Date("2026-12-09T08:00:00Z") });

    const response = await accept({ token });

    expect(response.statusCode).toBe(410);
    expect(errorOf(response)["code"]).toBe("VF_INVITE_EXPIRED");
    expect(store.memberships.size).toBe(0);
  });

  it("returns 403 VF_FORBIDDEN for an invite sent to another email, and it still works for the right user", async () => {
    const { accept, addInvite, store, isMember } = await setup();
    const token = addInvite();

    const wrong = await accept({ token }, OTHER_AUTH);

    expect(wrong.statusCode).toBe(403);
    expect(errorOf(wrong)["code"]).toBe("VF_FORBIDDEN");
    expect(isMember(OTHER_USER_ID)).toBe(false);
    expect(store.memberships.size).toBe(0);

    const right = await accept({ token });

    expect(right.statusCode).toBe(200);
    expect(isMember(ACCEPTER_ID)).toBe(true);
  });

  it("returns 400 VF_TOKEN_INVALID the second time the same token is accepted", async () => {
    const { accept, addInvite, store } = await setup();
    const token = addInvite();
    await accept({ token });

    const response = await accept({ token });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_TOKEN_INVALID");
    expect(store.memberships.size).toBe(1);
  });

  it("adds the membership with the invite's role and answers 200 with workspace_id and role", async () => {
    const { accept, addInvite, isMember, store } = await setup();
    const token = addInvite({ role: "approver" });

    const response = await accept({ token });

    expect(response.statusCode).toBe(200);
    const body = dataOf(response);
    expect(
      Object.keys(body)
        .filter((key) => key !== "request_id")
        .sort(),
    ).toEqual(["role", "workspace_id"]);
    expect(body).toMatchObject({ workspace_id: `ws_${WORKSPACE_UUID}`, role: "approver" });
    expect(isMember(ACCEPTER_ID)).toBe(true);
    expect([...store.memberships.values()][0]?.role.value).toBe("approver");
    expect(response.body).not.toContain(token);
  });
});
