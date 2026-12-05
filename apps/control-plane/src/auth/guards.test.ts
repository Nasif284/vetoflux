import "reflect-metadata";
import { Controller, Get, type Type } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { AuthenticateAccessToken, AuthorizeWorkspaceAction } from "../modules/identity/index.ts";
import { ACCESS_TOKEN_TTL_MS } from "../modules/identity/domain/session-policy.ts";
import { FakeAccessTokens } from "../modules/identity/test/fakes/fake-access-tokens.ts";
import { FakeMembershipReader } from "../modules/identity/test/fakes/fake-membership-reader.ts";
import { FixedClock } from "../modules/identity/test/fakes/fixed-clock.ts";
import { RecordingSecurityEventLog } from "../modules/identity/test/fakes/recording-security-event-log.ts";
import { configureHttpApp, createFastifyAdapter } from "../shared/http/http-app.ts";
import { AuthModule } from "./auth.module.ts";
import { CurrentUser, CurrentWorkspace } from "./current-user.decorator.ts";
import { Public, SignedIn } from "./public.decorator.ts";
import { RequireAction } from "./require-action.decorator.ts";

const NOW = new Date("2026-12-04T10:00:00.000Z");
const USER_ID = "0190a000-0000-7000-8000-000000000001";
const WORKSPACE_ID = "0190a000-0000-7000-8000-0000000000aa";
const WS = `ws_${WORKSPACE_ID}`;
const ERROR_KEYS = ["code", "message", "request_id", "retryable", "rule_id"];

// Counts how often a handler ran, so "the handler never runs" is checked, not assumed.
const handlerCalls = { count: 0 };

// ---- test-only controllers -------------------------------------------------------------

@Controller("test-public")
class PublicController {
  @Public()
  @Get()
  open(): { ok: boolean } {
    handlerCalls.count += 1;
    return { ok: true };
  }
}

@Controller("test-signed-in")
class SignedInController {
  @SignedIn()
  @Get()
  me(@CurrentUser() user: { userId: string }): { userId: string } {
    handlerCalls.count += 1;
    return { userId: user.userId };
  }
}

@Controller("workspaces/:ws/things")
class WorkspaceController {
  @RequireAction("manage_agents")
  @Get()
  list(@CurrentWorkspace() workspace: { userId: string; workspaceId: string; role: string }): {
    userId: string;
    workspaceId: string;
    role: string;
  } {
    handlerCalls.count += 1;
    return workspace;
  }
}

@Controller("bare")
class BareController {
  @Get()
  forgotten(): string {
    return "open";
  }
}

@Public()
@Controller("class-public")
class ClassPublicController {
  // Class-level @Public() covers this method, so it is fine alone.
  @Get()
  fine(): string {
    return "ok";
  }
}

@Public()
@Controller("class-and-method")
class ClassAndMethodController {
  // Class-level Public plus method-level SignedIn: two decorators together.
  @SignedIn()
  @Get()
  doubled(): string {
    return "no";
  }
}

@Controller("both")
class BothController {
  @Public()
  @SignedIn()
  @Get()
  confused(): string {
    return "no";
  }
}

@Controller("workspaces/:ws/signed")
class WsSignedInController {
  @SignedIn()
  @Get()
  missingAction(): string {
    return "no";
  }
}

@Controller("workspaces/:ws/public")
class WsPublicController {
  @Public()
  @Get()
  alsoMissing(): string {
    return "no";
  }
}

@Controller("no-ws")
class ActionWithoutWsController {
  @RequireAction("read")
  @Get()
  noParam(): string {
    return "no";
  }
}

// ---- helpers ---------------------------------------------------------------------------

class CountingMembershipReader extends FakeMembershipReader {
  calls = 0;

  override findRole(userId: string, workspaceId: string): Promise<string | null> {
    this.calls += 1;
    return super.findRole(userId, workspaceId);
  }
}

class ThrowingMembershipReader extends CountingMembershipReader {
  override findRole(): Promise<string | null> {
    this.calls += 1;
    return Promise.reject(new Error("db down: secret-connection-string"));
  }
}

class UnavailableMembershipReader extends CountingMembershipReader {
  override findRole(): Promise<string | null> {
    this.calls += 1;
    return Promise.reject(new DomainError("VF_DEPENDENCY_UNAVAILABLE", "pg pool timeout"));
  }
}

class ThrowingAccessTokens extends FakeAccessTokens {
  override verify(): Promise<never> {
    return Promise.reject(new Error("verifier broke: secret-key-material"));
  }
}

interface Started {
  app: NestFastifyApplication;
  accessTokens: FakeAccessTokens;
  memberships: CountingMembershipReader;
  clock: FixedClock;
  tokenFor: (userId: string) => Promise<string>;
}

describe("deny-by-default guards", () => {
  let app: NestFastifyApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
    handlerCalls.count = 0;
  });

  async function start(
    controllers: Type<unknown>[],
    options: {
      accessTokens?: FakeAccessTokens;
      memberships?: CountingMembershipReader;
    } = {},
  ): Promise<Started> {
    const accessTokens = options.accessTokens ?? new FakeAccessTokens();
    const memberships = options.memberships ?? new CountingMembershipReader();
    const clock = new FixedClock(NOW);
    const moduleRef = await Test.createTestingModule({
      imports: [
        AuthModule.register({
          authenticateAccessToken: new AuthenticateAccessToken({ verifier: accessTokens, clock }),
          authorizeWorkspaceAction: new AuthorizeWorkspaceAction({
            memberships,
            events: new RecordingSecurityEventLog(),
          }),
        }),
      ],
      controllers,
    }).compile();

    const created = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter());
    app = created;
    const logger = createLogger({
      service: "control-plane-test",
      level: "info",
      destination: { write: () => undefined },
    });
    await configureHttpApp(created, { logger });
    await created.init();
    await created.getHttpAdapter().getInstance().ready();

    return {
      app: created,
      accessTokens,
      memberships,
      clock,
      tokenFor: async (userId) => (await accessTokens.issue({ userId, now: NOW })).token,
    };
  }

  function get(
    url: string,
    headers: Record<string, string> = {},
  ): ReturnType<NestFastifyApplication["inject"]> {
    if (app === undefined) {
      throw new Error("app not started");
    }
    return app.inject({ method: "GET", url: `/api/v1/${url}`, headers });
  }

  function expectErrorShape(body: Record<string, unknown>, code: string): void {
    expect(Object.keys(body).sort()).toEqual(ERROR_KEYS);
    expect(body["code"]).toBe(code);
  }

  describe("startup route check", () => {
    it("makes start-up throw for a route with no auth decorator, naming controller and method", async () => {
      const failure = start([BareController]);

      await expect(failure).rejects.toThrow(/BareController/);
      await expect(start([BareController])).rejects.toThrow(/forgotten/);
    });

    it("makes start-up throw for a route with both @Public and @SignedIn", async () => {
      await expect(start([BothController])).rejects.toThrow(/BothController/);
      await expect(start([BothController])).rejects.toThrow(/confused/);
    });

    it("counts class-level and method-level decorators together", async () => {
      await expect(start([ClassAndMethodController])).rejects.toThrow(/ClassAndMethodController/);
      await expect(start([ClassAndMethodController])).rejects.toThrow(/doubled/);
    });

    it("accepts a class-level decorator alone", async () => {
      const { app: started } = await start([ClassPublicController]);

      const response = await started.inject({ method: "GET", url: "/api/v1/class-public" });

      expect(response.statusCode).toBe(200);
    });

    it("makes start-up throw for a :ws route with @SignedIn and no @RequireAction", async () => {
      await expect(start([WsSignedInController])).rejects.toThrow(/WsSignedInController/);
      await expect(start([WsSignedInController])).rejects.toThrow(/missingAction/);
    });

    it("makes start-up throw for a :ws route with @Public and no @RequireAction", async () => {
      await expect(start([WsPublicController])).rejects.toThrow(/WsPublicController/);
      await expect(start([WsPublicController])).rejects.toThrow(/alsoMissing/);
    });

    it("makes start-up throw for a @RequireAction route with no :ws parameter", async () => {
      await expect(start([ActionWithoutWsController])).rejects.toThrow(/ActionWithoutWsController/);
      await expect(start([ActionWithoutWsController])).rejects.toThrow(/noParam/);
    });

    it("starts when every route is decorated correctly", async () => {
      const { app: started } = await start([
        PublicController,
        SignedInController,
        WorkspaceController,
        ClassPublicController,
      ]);

      const response = await started.inject({ method: "GET", url: "/api/v1/test-public" });

      expect(response.statusCode).toBe(200);
    });
  });

  describe("access-token guard", () => {
    it("returns 401 VF_UNAUTHENTICATED without Authorization and never runs the handler", async () => {
      await start([SignedInController]);

      const response = await get("test-signed-in");

      expect(response.statusCode).toBe(401);
      expectErrorShape(response.json<Record<string, unknown>>(), "VF_UNAUTHENTICATED");
      expect(handlerCalls.count).toBe(0);
    });

    it.each([
      ["a Basic scheme", "Basic dXNlcjpwYXNz"],
      ["a Bearer with an empty token", "Bearer "],
      ["a Bearer with no token and no space", "Bearer"],
      ["a Bearer with two tokens", "Bearer a b"],
      ["a garbage token", "Bearer not-a-real-token"],
    ])("returns 401 VF_UNAUTHENTICATED for %s", async (_name, header) => {
      await start([SignedInController]);

      const response = await get("test-signed-in", { authorization: header });

      expect(response.statusCode).toBe(401);
      expect(response.json<{ code: string }>().code).toBe("VF_UNAUTHENTICATED");
      expect(handlerCalls.count).toBe(0);
    });

    it("returns 401 VF_TOKEN_EXPIRED for an expired token", async () => {
      const { tokenFor, clock } = await start([SignedInController]);
      const token = await tokenFor(USER_ID);
      clock.advance(ACCESS_TOKEN_TTL_MS + 1000);

      const response = await get("test-signed-in", { authorization: `Bearer ${token}` });

      expect(response.statusCode).toBe(401);
      expectErrorShape(response.json<Record<string, unknown>>(), "VF_TOKEN_EXPIRED");
      expect(handlerCalls.count).toBe(0);
    });

    it("accepts the scheme in any letter case", async () => {
      const { tokenFor } = await start([SignedInController]);
      const token = await tokenFor(USER_ID);

      const response = await get("test-signed-in", { authorization: `bearer ${token}` });

      expect(response.statusCode).toBe(200);
    });

    it("lets a valid token through and gives the handler the user ID", async () => {
      const { tokenFor } = await start([SignedInController]);
      const token = await tokenFor(USER_ID);

      const response = await get("test-signed-in", { authorization: `Bearer ${token}` });

      expect(response.statusCode).toBe(200);
      expect(response.json<{ userId: string }>().userId).toBe(USER_ID);
    });

    it("ignores the refresh cookie", async () => {
      const { tokenFor } = await start([SignedInController]);
      const token = await tokenFor(USER_ID);

      const refreshOnly = await get("test-signed-in", {
        cookie: "vf_refresh=refresh-looking-value",
      });
      const accessInCookie = await get("test-signed-in", { cookie: `vf_refresh=${token}` });
      const accessInOtherCookie = await get("test-signed-in", { cookie: `access_token=${token}` });

      expect(refreshOnly.statusCode).toBe(401);
      expect(accessInCookie.statusCode).toBe(401);
      expect(accessInOtherCookie.statusCode).toBe(401);
      expect(handlerCalls.count).toBe(0);
    });

    it("lets a @Public route work without a token", async () => {
      await start([PublicController]);

      const response = await get("test-public");

      expect(response.statusCode).toBe(200);
      expect(handlerCalls.count).toBe(1);
    });

    it("lets a @Public route work even with a garbage Authorization header", async () => {
      await start([PublicController]);

      const response = await get("test-public", { authorization: "Bearer garbage" });

      expect(response.statusCode).toBe(200);
    });

    it("fails closed with 500 VF_INTERNAL_ERROR when the token check throws", async () => {
      await start([SignedInController], { accessTokens: new ThrowingAccessTokens() });

      const response = await get("test-signed-in", { authorization: "Bearer anything" });

      expect(response.statusCode).toBe(500);
      expect(response.json<{ code: string }>().code).toBe("VF_INTERNAL_ERROR");
      expect(response.body).not.toContain("secret-key-material");
      expect(handlerCalls.count).toBe(0);
    });
  });

  describe("workspace role guard", () => {
    it("lets a member with an allowed role in and gives the handler user, workspace and role", async () => {
      const { tokenFor, memberships } = await start([WorkspaceController]);
      memberships.setRole(USER_ID, WORKSPACE_ID, "admin");
      const token = await tokenFor(USER_ID);

      const response = await get(`workspaces/${WS}/things`, { authorization: `Bearer ${token}` });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
        role: "admin",
      });
    });

    it("returns 403 VF_FORBIDDEN for a non-member", async () => {
      const { tokenFor } = await start([WorkspaceController]);
      const token = await tokenFor(USER_ID);

      const response = await get(`workspaces/${WS}/things`, { authorization: `Bearer ${token}` });

      expect(response.statusCode).toBe(403);
      expectErrorShape(response.json<Record<string, unknown>>(), "VF_FORBIDDEN");
      expect(handlerCalls.count).toBe(0);
    });

    it("returns 403 VF_FORBIDDEN for a role the action does not allow", async () => {
      const { tokenFor, memberships } = await start([WorkspaceController]);
      memberships.setRole(USER_ID, WORKSPACE_ID, "viewer");
      const token = await tokenFor(USER_ID);

      const response = await get(`workspaces/${WS}/things`, { authorization: `Bearer ${token}` });

      expect(response.statusCode).toBe(403);
      expect(response.json<{ code: string }>().code).toBe("VF_FORBIDDEN");
      expect(handlerCalls.count).toBe(0);
    });

    it("denies a member of workspace A who asks for workspace B", async () => {
      const { tokenFor, memberships } = await start([WorkspaceController]);
      memberships.setRole(USER_ID, WORKSPACE_ID, "owner");
      const token = await tokenFor(USER_ID);
      const otherWorkspace = "0190a000-0000-7000-8000-0000000000bb";

      const response = await get(`workspaces/ws_${otherWorkspace}/things`, {
        authorization: `Bearer ${token}`,
      });

      expect(response.statusCode).toBe(403);
      expect(handlerCalls.count).toBe(0);
    });

    it.each([
      ["no ws_ prefix", WORKSPACE_ID],
      ["ws_ and not a UUID", "ws_not-a-uuid"],
      ["a usr_ ID", `usr_${WORKSPACE_ID}`],
    ])(
      "returns 403 VF_FORBIDDEN for a malformed workspace ID (%s) without reading memberships",
      async (_name, ws) => {
        const { tokenFor, memberships } = await start([WorkspaceController]);
        memberships.setRole(USER_ID, WORKSPACE_ID, "owner");
        const token = await tokenFor(USER_ID);

        const response = await get(`workspaces/${ws}/things`, { authorization: `Bearer ${token}` });

        expect(response.statusCode).toBe(403);
        expect(response.json<{ code: string }>().code).toBe("VF_FORBIDDEN");
        expect(memberships.calls).toBe(0);
        expect(handlerCalls.count).toBe(0);
      },
    );

    it("returns 401 without a token and never reads memberships", async () => {
      const { memberships } = await start([WorkspaceController]);

      const response = await get(`workspaces/${WS}/things`);

      expect(response.statusCode).toBe(401);
      expect(response.json<{ code: string }>().code).toBe("VF_UNAUTHENTICATED");
      expect(memberships.calls).toBe(0);
      expect(handlerCalls.count).toBe(0);
    });

    it("fails closed with 503 VF_DEPENDENCY_UNAVAILABLE when the database is unavailable", async () => {
      const { tokenFor } = await start([WorkspaceController], {
        memberships: new UnavailableMembershipReader(),
      });
      const token = await tokenFor(USER_ID);

      const response = await get(`workspaces/${WS}/things`, { authorization: `Bearer ${token}` });

      expect(response.statusCode).toBe(503);
      const body = response.json<{ code: string; retryable: boolean }>();
      expect(body.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
      expect(body.retryable).toBe(true);
      expect(response.body).not.toContain("pg pool timeout");
      expect(handlerCalls.count).toBe(0);
    });

    it("fails closed with 500 when the membership lookup throws", async () => {
      const { tokenFor } = await start([WorkspaceController], {
        memberships: new ThrowingMembershipReader(),
      });
      const token = await tokenFor(USER_ID);

      const response = await get(`workspaces/${WS}/things`, { authorization: `Bearer ${token}` });

      expect(response.statusCode).toBe(500);
      expect(response.json<{ code: string }>().code).toBe("VF_INTERNAL_ERROR");
      expect(response.body).not.toContain("secret-connection-string");
      expect(handlerCalls.count).toBe(0);
    });
  });
});
