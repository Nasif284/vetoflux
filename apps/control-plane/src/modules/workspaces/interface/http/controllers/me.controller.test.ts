import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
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
import { GetCurrentUserUseCase } from "../../../application/use-cases/workspaces/get-current-user.use-case.ts";
import { GET_CURRENT_USER } from "../../../application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { MeController } from "./me.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const OTHER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const DELETED_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99";
const AUTH = { authorization: "Bearer good-token" };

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

function workspacesOf(response: LightMyRequestResponse): Record<string, unknown>[] {
  const workspaces = dataOf(response)["workspaces"];
  if (!Array.isArray(workspaces)) {
    throw new Error("expected workspaces to be an array");
  }
  return workspaces.map(asRecord);
}

function slugsOf(response: LightMyRequestResponse): unknown[] {
  return workspacesOf(response).map((entry) => entry["slug"]);
}

// A UUIDv7-looking id; a bigger `n` sorts later.
function workspaceUuid(n: number): string {
  return `0193a5e0-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const users = new InMemoryUserDirectory();
  users.add({
    userId: UserId.create(USER_ID),
    email: EmailAddress.create("ada@example.com"),
    displayName: "Ada Lovelace",
  });
  users.add({
    userId: UserId.create(OTHER_USER_ID),
    email: EmailAddress.create("grace@example.com"),
    displayName: "Grace Hopper",
  });
  // No grants at all: GET /me must not need one.
  const authorizer = new FakeWorkspaceAuthorizer(["read"], []);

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
    controllers: [MeController],
    providers: [
      { provide: GET_CURRENT_USER, useValue: new GetCurrentUserUseCase({ users, transaction }) },
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(
          new Map([
            ["good-token", USER_ID],
            ["other-token", OTHER_USER_ID],
            ["deleted-token", DELETED_USER_ID],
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

  /** Seeds a workspace and a membership for `userId`; `suspended` makes the workspace inactive. */
  function addWorkspaceFor(n: number, userId: string, role: string, suspended = false): void {
    const fresh = Workspace.create({
      id: WorkspaceId.create(workspaceUuid(n)),
      slug: WorkspaceSlug.create(`acme-${String(n)}`),
      name: WorkspaceName.create(`Workspace ${String(n)}`),
      timeZone: TimeZone.create("UTC"),
      createdBy: UserId.create(userId),
      now: T0,
    });
    const workspace = suspended
      ? Workspace.restore({
          id: fresh.id,
          slug: fresh.slug,
          name: fresh.name,
          timeZone: fresh.timeZone,
          status: "suspended",
          failModeWriteTools: fresh.failModeWriteTools,
          failModeReadTools: fresh.failModeReadTools,
          auditRetentionClass: fresh.auditRetentionClass,
          dailyBudgetMicros: fresh.dailyBudgetMicros,
          restoreLlmReplies: fresh.restoreLlmReplies,
          configVersion: fresh.configVersion,
          createdBy: fresh.createdBy,
          createdAt: fresh.createdAt,
          archivedAt: null,
          version: fresh.version,
        })
      : fresh;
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

  return {
    addWorkspaceFor,
    authorizer,
    get: (headers: Record<string, string> = AUTH): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url: "/me", headers }),
    getWithoutAuth: (): Promise<LightMyRequestResponse> =>
      created.inject({ method: "GET", url: "/me" }),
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

describe("GET /me", () => {
  it("returns 401 without a bearer token", async () => {
    const { getWithoutAuth } = await setup();

    const response = await getWithoutAuth();

    expect(response.statusCode).toBe(401);
  });

  it("returns 401 VF_UNAUTHENTICATED when the token's user has no profile any more", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, DELETED_USER_ID, "owner");

    const response = await get({ authorization: "Bearer deleted-token" });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expect(response.body).not.toContain("acme-1");
  });

  it("returns the user and an empty workspace list when there are no memberships", async () => {
    const { get } = await setup();

    const response = await get();

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)).toEqual({
      user: {
        id: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77",
        email: "ada@example.com",
        display_name: "Ada Lovelace",
      },
      workspaces: [],
    });
  });

  it("lists the caller's workspaces with the caller's role, in id order", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(2, USER_ID, "viewer");
    addWorkspaceFor(1, USER_ID, "owner");

    const response = await get();

    expect(response.statusCode).toBe(200);
    expect(workspacesOf(response)).toEqual([
      { id: `ws_${workspaceUuid(1)}`, slug: "acme-1", name: "Workspace 1", role: "owner" },
      { id: `ws_${workspaceUuid(2)}`, slug: "acme-2", name: "Workspace 2", role: "viewer" },
    ]);
  });

  it("never lists another user's workspaces", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, USER_ID, "owner");
    addWorkspaceFor(2, OTHER_USER_ID, "owner");

    const response = await get();

    expect(slugsOf(response)).toEqual(["acme-1"]);
  });

  it("leaves out a suspended workspace of the caller", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, USER_ID, "owner");
    addWorkspaceFor(2, USER_ID, "admin", true);

    const response = await get();

    expect(slugsOf(response)).toEqual(["acme-1"]);
  });

  it("shows another signed-in user their own profile and workspaces", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, USER_ID, "owner");
    addWorkspaceFor(2, OTHER_USER_ID, "admin");

    const response = await get({ authorization: "Bearer other-token" });

    expect(asRecord(dataOf(response)["user"])["email"]).toBe("grace@example.com");
    expect(slugsOf(response)).toEqual(["acme-2"]);
  });

  it("has exactly the public keys at every level", async () => {
    const { get, addWorkspaceFor } = await setup();
    addWorkspaceFor(1, USER_ID, "owner");

    const response = await get();

    expect(Object.keys(dataOf(response)).sort()).toEqual(["user", "workspaces"]);
    expect(Object.keys(asRecord(dataOf(response)["user"])).sort()).toEqual([
      "display_name",
      "email",
      "id",
    ]);
    expect(Object.keys(workspacesOf(response)[0] ?? {}).sort()).toEqual([
      "id",
      "name",
      "role",
      "slug",
    ]);
  });

  it("needs no workspace grant: the authorizer is never asked", async () => {
    const { get, authorizer } = await setup();

    const response = await get();

    expect(response.statusCode).toBe(200);
    expect(authorizer.received).toEqual([]);
  });
});
