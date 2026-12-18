import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { FakeAccountDirectory } from "../../../../../../test/fakes/workspaces/services/fake-account-directory.ts";
import { FakeRateLimiter } from "../../../../../../test/fakes/workspaces/services/fake-rate-limiter.ts";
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
import { PREVIEW_INVITE } from "../../../application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import { PreviewInviteUseCase } from "../../../application/use-cases/invites/preview-invite.use-case.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { InvitePreviewController } from "./invite-preview.controller.ts";

const NOW = new Date("2026-12-09T08:30:00Z");
const T0 = new Date("2026-12-08T10:00:00Z");
const EXPIRES_AT = new Date("2026-12-15T10:00:00Z");
const WORKSPACE_UUID = "0193a5e0-7b1c-7d2e-8f3a-000000000001";
const INVITER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const INVITED_EMAIL = "invitee@example.com";
const URL = "/invites/preview";

type LightMyRequestResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  return objectOf(response.json());
}

function dataOf(response: LightMyRequestResponse): Record<string, unknown> {
  return objectOf(bodyOf(response)["data"]);
}

function errorOf(response: LightMyRequestResponse): Record<string, unknown> {
  return objectOf(bodyOf(response)["error"]);
}

/** The body without the per-request id, so two answers can be compared byte for byte. */
function bodyWithoutRequestId(response: LightMyRequestResponse): string {
  const rest = Object.fromEntries(
    Object.entries(errorOf(response)).filter(([key]) => key !== "requestId"),
  );
  return JSON.stringify({ ...bodyOf(response), error: rest });
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const accounts = new FakeAccountDirectory();
  const tokens = new FakeOpaqueTokenFactory();
  const rateLimiter = new FakeRateLimiter();
  transaction.repositories.inviters.addName(UserId.create(INVITER_ID), "Ivy Inviter");

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [InvitePreviewController],
    providers: [
      {
        provide: PREVIEW_INVITE,
        useValue: new PreviewInviteUseCase({
          transaction,
          accounts,
          tokens,
          rateLimiter,
          clock,
          settings: { previewPerIp: { limit: 30, windowSeconds: 600 } },
        }),
      },
      { provide: REQUEST_AUTHENTICATOR, useValue: new FakeRequestAuthenticator(new Map()) },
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
  const inviterMembership = Membership.restore({
    id: MembershipId.create("0193a5e0-7b1c-7d2e-8f3a-00000000aaaa"),
    workspaceId: workspace.id,
    userId: UserId.create(INVITER_ID),
    role: Role.create("owner"),
    invitedBy: null,
    createdAt: T0,
    updatedAt: T0,
    version: 1,
  });
  store.memberships.set(inviterMembership.id.value, inviterMembership);

  let inviteCount = 0;
  function addInvite(
    options: { role?: string; expiresAt?: Date; acceptedAt?: Date | null; store?: boolean } = {},
  ): string {
    inviteCount += 1;
    const issued = tokens.create();
    const acceptedAt = options.acceptedAt ?? null;
    const invite = Invite.restore({
      id: InviteId.create(`0193a5e3-7b1c-7d2e-8f3a-00000000000${String(inviteCount)}`),
      workspaceId: workspace.id,
      email: EmailAddress.create(INVITED_EMAIL),
      role: InviteRole.create(options.role ?? "approver"),
      tokenHash: issued.hash,
      createdBy: UserId.create(INVITER_ID),
      createdAt: T0,
      expiresAt: options.expiresAt ?? EXPIRES_AT,
      acceptedAt,
      acceptedBy: acceptedAt === null ? null : UserId.create(INVITER_ID),
    });
    if (options.store !== false) {
      store.invites.set(invite.id.value, invite);
    }
    return issued.value;
  }

  return {
    store,
    accounts,
    rateLimiter,
    addInvite,
    // No Authorization header: the route is public.
    preview: (payload: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      created.inject({ method: "POST", url: URL, payload }),
  };
}

describe("POST /invites/preview", () => {
  it("answers 200 without an Authorization header with the preview and the message", async () => {
    const { preview, addInvite, accounts } = await setup();
    const token = addInvite({ role: "approver" });
    accounts.add(EmailAddress.create(INVITED_EMAIL));

    const response = await preview({ token });

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)["message"]).toBe("Invite found.");
    const data = dataOf(response);
    expect(Object.keys(data).sort()).toEqual([
      "accountExists",
      "email",
      "expiresAt",
      "inviterDisplayName",
      "role",
      "workspaceName",
    ]);
    expect(data).toEqual({
      workspaceName: "Acme",
      inviterDisplayName: "Ivy Inviter",
      email: INVITED_EMAIL,
      role: "approver",
      expiresAt: EXPIRES_AT.toISOString(),
      accountExists: true,
    });
    expect(response.body).not.toContain(token);
  });

  it("answers accountExists false for an email with no account", async () => {
    const { preview, addInvite } = await setup();
    const token = addInvite();

    const response = await preview({ token });

    expect(response.statusCode).toBe(200);
    expect(dataOf(response)["accountExists"]).toBe(false);
  });

  it("preview answers byte-identical bodies (except requestId) for unknown, used and cancelled tokens", async () => {
    const { preview, addInvite } = await setup();
    const used = addInvite({ acceptedAt: new Date("2026-12-08T12:00:00Z") });
    const cancelled = addInvite({ store: false });

    const unknownResponse = await preview({ token: "never-issued" });
    const usedResponse = await preview({ token: used });
    const cancelledResponse = await preview({ token: cancelled });

    for (const response of [unknownResponse, usedResponse, cancelledResponse]) {
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_TOKEN_INVALID");
    }
    const reference = bodyWithoutRequestId(unknownResponse);
    expect(bodyWithoutRequestId(usedResponse)).toBe(reference);
    expect(bodyWithoutRequestId(cancelledResponse)).toBe(reference);
  });

  it("preview answers 410 for an expired token with no workspace, inviter or email in the body", async () => {
    const { preview, addInvite } = await setup();
    const token = addInvite({ expiresAt: new Date("2026-12-09T08:00:00Z") });

    const response = await preview({ token });

    expect(response.statusCode).toBe(410);
    expect(errorOf(response)["code"]).toBe("VF_INVITE_EXPIRED");
    expect(response.body).not.toContain("Acme");
    expect(response.body).not.toContain("Ivy Inviter");
    expect(response.body).not.toContain(INVITED_EMAIL);
    expect(response.body).not.toContain(token);
  });

  it("returns 400 VF_VALIDATION_FAILED for a token over 43 characters", async () => {
    const { preview } = await setup();

    const response = await preview({ token: "t".repeat(44) });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("returns 400 VF_VALIDATION_FAILED when the token is missing", async () => {
    const { preview } = await setup();

    const response = await preview({});

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it.each([
    ["email", { email: "other@example.com" }],
    ["role", { role: "admin" }],
  ])("returns 400 VF_VALIDATION_FAILED for an unknown field (%s)", async (_n, extra) => {
    const { preview, addInvite } = await setup();
    const token = addInvite();

    const response = await preview({ token, ...extra });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("returns 429 VF_RATE_LIMITED when the rate limiter refuses", async () => {
    const { preview, addInvite, rateLimiter } = await setup();
    const token = addInvite();
    rateLimiter.refuse(RateLimitScopes.INVITE_PREVIEW_BY_IP);

    const response = await preview({ token });

    expect(response.statusCode).toBe(429);
    expect(errorOf(response)["code"]).toBe("VF_RATE_LIMITED");
    expect(rateLimiter.hits).toHaveLength(1);
  });

  it("returns 503 VF_DEPENDENCY_UNAVAILABLE when the rate limiter is down (fails closed)", async () => {
    const { preview, addInvite, rateLimiter } = await setup();
    const token = addInvite();
    rateLimiter.failWith(WorkspacesErrors.rateLimiterUnavailable(new Error("db down")));

    const response = await preview({ token });

    expect(response.statusCode).toBe(503);
    expect(errorOf(response)["code"]).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(response.body).not.toContain("Acme");
  });

  // "responds with Cache-Control: no-store" is not tested here: this module does not register the
  // security-headers hook, so that check belongs to the e2e test.
});
