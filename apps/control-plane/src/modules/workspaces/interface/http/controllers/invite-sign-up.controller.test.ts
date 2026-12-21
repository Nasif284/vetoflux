import fastifyCookie from "@fastify/cookie";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { FakeInvitedAccounts } from "../../../../../../test/fakes/workspaces/services/fake-invited-accounts.ts";
import { FakeRateLimiter } from "../../../../../../test/fakes/workspaces/services/fake-rate-limiter.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  REFRESH_COOKIE_MAX_AGE_SECONDS,
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
} from "../../../../../shared/interface/http/cookies/refresh-token.cookie.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { RedeemInviteUseCase } from "../../../application/use-cases/invites/redeem-invite.use-case.ts";
import { SignUpWithInviteUseCase } from "../../../application/use-cases/invites/sign-up-with-invite.use-case.ts";
import { SIGN_UP_WITH_INVITE } from "../../../application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import {
  INVITE_SIGN_UP_HTTP_OPTIONS,
  InviteSignUpController,
} from "./invite-sign-up.controller.ts";

const NOW = new Date("2026-12-09T08:30:00Z");
const T0 = new Date("2026-12-08T10:00:00Z");
const WORKSPACE_UUID = "0193a5e0-7b1c-7d2e-8f3a-000000000001";
const INVITER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const NEW_USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const INVITED_EMAIL = "invitee@example.com";
const PASSWORD = "correct horse battery staple";
const DISPLAY_NAME = "New Person";
const URL = "/auth/invite-signup";
const FOURTEEN_DAYS_IN_SECONDS = 14 * 24 * 60 * 60;
// The fake account's access token expires on 2026-12-31T00:00:00Z.
const EXPECTED_EXPIRES_IN = 1_870_200;

type LightMyRequestResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

interface ParsedCookie {
  name: string;
  value: string;
  attributes: Map<string, string>;
}

function parseSetCookie(header: string): ParsedCookie {
  const [pair = "", ...attributeParts] = header.split(";").map((part) => part.trim());
  const separator = pair.indexOf("=");
  const attributes = new Map<string, string>();
  for (const part of attributeParts) {
    const at = part.indexOf("=");
    const key = (at === -1 ? part : part.slice(0, at)).toLowerCase();
    attributes.set(key, at === -1 ? "" : part.slice(at + 1));
  }
  return { name: pair.slice(0, separator), value: pair.slice(separator + 1), attributes };
}

function refreshCookieOf(response: LightMyRequestResponse): ParsedCookie | undefined {
  const header = response.headers["set-cookie"];
  if (header === undefined) {
    return undefined;
  }
  return (Array.isArray(header) ? header : [header])
    .map(parseSetCookie)
    .find((cookie) => cookie.name === REFRESH_COOKIE_NAME);
}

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

function bodyWithoutRequestId(response: LightMyRequestResponse): Record<string, unknown> {
  return {
    ...bodyOf(response),
    error: Object.fromEntries(
      Object.entries(errorOf(response)).filter(([key]) => key !== "requestId"),
    ),
  };
}

async function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const rateLimiter = new FakeRateLimiter();
  const accounts = new FakeInvitedAccounts({ store, transaction, newUserIds: [NEW_USER_UUID] });
  const signUp = new SignUpWithInviteUseCase({
    transaction,
    accounts,
    tokens,
    rateLimiter,
    clock,
    redeemInvite: new RedeemInviteUseCase({ ids }),
    settings: {
      signUpPerIp: { limit: 20, windowSeconds: 3600 },
      signUpPerToken: { limit: 10, windowSeconds: 3600 },
    },
  });

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [InviteSignUpController],
    providers: [
      { provide: SIGN_UP_WITH_INVITE, useValue: signUp },
      { provide: INVITE_SIGN_UP_HTTP_OPTIONS, useValue: { clock } },
      // The global guard is on, so the route must be public to work without a token.
      { provide: REQUEST_AUTHENTICATOR, useValue: new FakeRequestAuthenticator(new Map()) },
      { provide: APP_GUARD, useClass: AuthenticationGuard },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
      { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.register(fastifyCookie);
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
    options: { expiresAt?: Date; acceptedAt?: Date | null; stored?: boolean } = {},
  ): string {
    const issued = tokens.create();
    const acceptedAt = options.acceptedAt ?? null;
    const invite = Invite.restore({
      id: InviteId.create("0193a5e3-7b1c-7d2e-8f3a-000000000001"),
      workspaceId: workspace.id,
      email: EmailAddress.create(INVITED_EMAIL),
      role: InviteRole.create("approver"),
      tokenHash: issued.hash,
      createdBy: UserId.create(INVITER_ID),
      createdAt: T0,
      expiresAt: options.expiresAt ?? new Date("2026-12-15T10:00:00Z"),
      acceptedAt,
      acceptedBy: acceptedAt === null ? null : UserId.create(INVITER_ID),
    });
    if (options.stored !== false) {
      store.invites.set(invite.id.value, invite);
    }
    return issued.value;
  }

  return {
    store,
    accounts,
    rateLimiter,
    addInvite,
    signUpWith: (payload: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      created.inject({ method: "POST", url: URL, payload }),
    validBody: (token: string): Record<string, unknown> => ({
      token,
      displayName: DISPLAY_NAME,
      password: PASSWORD,
    }),
  };
}

describe("POST /auth/invite-signup", () => {
  it("answers 201 with the session body and the invite message, without an Authorization header", async () => {
    const { signUpWith, validBody, addInvite, store } = await setup();
    const token = addInvite();

    const response = await signUpWith(validBody(token));

    expect(response.statusCode).toBe(201);
    expect(bodyOf(response)["message"]).toBe("Account created and invite accepted.");
    const data = dataOf(response);
    expect(
      Object.keys(data)
        .filter((key) => key !== "request_id")
        .sort(),
    ).toEqual(["accessToken", "expiresIn", "tokenType", "user"]);
    expect(data["accessToken"]).toBe(`access-${NEW_USER_UUID}`);
    expect(data["tokenType"]).toBe("Bearer");
    expect(data["expiresIn"]).toBe(EXPECTED_EXPIRES_IN);
    expect(asRecord(data["user"])).toEqual({
      id: `usr_${NEW_USER_UUID.replaceAll("-", "")}`,
      email: INVITED_EMAIL,
      displayName: DISPLAY_NAME,
      emailVerifiedAt: "2026-12-09T08:30:00.000Z",
    });
    expect(store.memberships.size).toBe(1);
  });

  it("sets the refresh cookie with the shared attributes and keeps the refresh token out of the body", async () => {
    const { signUpWith, validBody, addInvite } = await setup();
    const token = addInvite();

    const response = await signUpWith(validBody(token));

    const cookie = refreshCookieOf(response);
    expect(cookie?.name).toBe("__Secure-vf_rt");
    expect(cookie?.value).toBe(`refresh-${NEW_USER_UUID}`);
    expect(cookie?.attributes.get("path")).toBe(REFRESH_COOKIE_PATH);
    expect(cookie?.attributes.get("max-age")).toBe(String(REFRESH_COOKIE_MAX_AGE_SECONDS));
    expect(REFRESH_COOKIE_MAX_AGE_SECONDS).toBe(FOURTEEN_DAYS_IN_SECONDS);
    expect(cookie?.attributes.has("httponly")).toBe(true);
    expect(cookie?.attributes.has("secure")).toBe(true);
    expect(cookie?.attributes.get("samesite")?.toLowerCase()).toBe("strict");
    expect(cookie?.attributes.has("domain")).toBe(false);
    expect(response.body).not.toContain(`refresh-${NEW_USER_UUID}`);
  });

  it("invite-signup answers byte-identical bodies (except requestId) for unknown, used and cancelled tokens", async () => {
    const { signUpWith, validBody, addInvite, store, accounts } = await setup();
    const used = addInvite({ acceptedAt: new Date("2026-12-08T12:00:00Z") });
    const cancelled = addInvite({ stored: false });
    const before = store.snapshot();

    const unknown = await signUpWith(validBody("never-issued-token"));
    const usedResponse = await signUpWith(validBody(used));
    const cancelledResponse = await signUpWith(validBody(cancelled));

    for (const response of [unknown, usedResponse, cancelledResponse]) {
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_TOKEN_INVALID");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
    const expected = JSON.stringify(bodyWithoutRequestId(unknown));
    expect(JSON.stringify(bodyWithoutRequestId(usedResponse))).toBe(expected);
    expect(JSON.stringify(bodyWithoutRequestId(cancelledResponse))).toBe(expected);
    expect(accounts.calls).toBe(0);
    expect(store.snapshot()).toEqual(before);
  });

  it("returns 410 VF_INVITE_EXPIRED for an expired invite without the workspace, inviter or email in the body, and no cookie", async () => {
    const { signUpWith, validBody, addInvite, accounts } = await setup();
    const token = addInvite({ expiresAt: new Date("2026-12-09T08:00:00Z") });

    const response = await signUpWith(validBody(token));

    expect(response.statusCode).toBe(410);
    expect(errorOf(response)["code"]).toBe("VF_INVITE_EXPIRED");
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(accounts.calls).toBe(0);
    for (const leaked of [INVITED_EMAIL, "Acme", "acme", WORKSPACE_UUID, INVITER_ID, token]) {
      expect(response.body).not.toContain(leaked);
    }
  });

  it.each([
    ["role", { role: "admin" }],
    ["email", { email: "someone-else@example.com" }],
  ])(
    "invite-signup with unknown fields (%s) returns 400 VF_VALIDATION_FAILED",
    async (_name, extra) => {
      const { signUpWith, validBody, addInvite, accounts, store } = await setup();
      const token = addInvite();

      const response = await signUpWith({ ...validBody(token), ...extra });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(accounts.calls).toBe(0);
      expect(store.memberships.size).toBe(0);
    },
  );

  it.each([
    ["token over 43 characters", { token: "t".repeat(44) }],
    ["display name over 100 characters", { displayName: "d".repeat(101) }],
    ["password over 128 characters", { password: "p".repeat(129) }],
    ["token missing", { token: undefined }],
    ["display name missing", { displayName: undefined }],
    ["password missing", { password: undefined }],
  ])("returns 400 VF_VALIDATION_FAILED for %s", async (_name, override) => {
    const { signUpWith, validBody, addInvite, accounts } = await setup();
    const token = addInvite();

    const response = await signUpWith({ ...validBody(token), ...override });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(accounts.calls).toBe(0);
  });

  it("returns 409 VF_CONFLICT with no cookie when the account cannot be created, and leaves the invite open", async () => {
    const { signUpWith, validBody, addInvite, accounts, store } = await setup();
    const token = addInvite();
    accounts.failBeforeJoin(WorkspacesErrors.openInviteExists());

    const response = await signUpWith(validBody(token));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(store.memberships.size).toBe(0);
  });

  it("returns 429 VF_RATE_LIMITED with no cookie when the IP bucket is full", async () => {
    const { signUpWith, validBody, addInvite, rateLimiter, accounts } = await setup();
    const token = addInvite();
    rateLimiter.refuse(RateLimitScopes.INVITE_SIGN_UP_BY_IP);

    const response = await signUpWith(validBody(token));

    expect(response.statusCode).toBe(429);
    expect(errorOf(response)["code"]).toBe("VF_RATE_LIMITED");
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(accounts.calls).toBe(0);
  });
});
