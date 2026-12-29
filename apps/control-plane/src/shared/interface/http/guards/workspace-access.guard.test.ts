import { Controller, Get, Req } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeRequestAuthenticator } from "../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { S4_REDACT_PATHS } from "../../../infrastructure/logging/redact-paths.ts";
import { RequireWorkspaceAction } from "../decorators/require-workspace-action.decorator.ts";
import { GlobalErrorFilter } from "../filters/error.filter.ts";
import { AuthenticationGuard, REQUEST_AUTHENTICATOR } from "./authentication.guard.ts";
import { DenyAllWorkspaceAuthorizer } from "./deny-all.authenticators.ts";
import {
  WORKSPACE_AUTHORIZER,
  WorkspaceAccessGuard,
  type IWorkspaceAccessRequest,
  type IWorkspaceAuthorizer,
} from "./workspace-access.guard.ts";

const WS_A = "0193a5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8b";
const WS_B = "0193a5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8c";
const AUTH = { authorization: "Bearer good-token" };

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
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

function workspaceIdOf(request: unknown): unknown {
  return asRecord(request)["workspaceId"];
}

@Controller("workspaces/:ws/agents")
class AgentsController {
  @RequireWorkspaceAction("read")
  @Get()
  list(@Req() request: unknown): { workspaceId: unknown } {
    return { workspaceId: workspaceIdOf(request) };
  }
}

@Controller("workspaces/:ws/no-action")
class NoActionController {
  @Get()
  list(): { ok: boolean } {
    return { ok: true };
  }
}

@RequireWorkspaceAction("read")
@Controller("workspaces/:ws/members")
class ClassActionController {
  @Get("inherited")
  inherited(): { ok: boolean } {
    return { ok: true };
  }

  @RequireWorkspaceAction("manage_agents")
  @Get("overridden")
  overridden(): { ok: boolean } {
    return { ok: true };
  }
}

@Controller("plain")
class PlainController {
  @Get()
  index(): { ok: boolean } {
    return { ok: true };
  }
}

class RejectingAuthorizer implements IWorkspaceAuthorizer {
  readonly #error: Error;
  constructor(error: Error) {
    this.#error = error;
  }
  authorize(): Promise<boolean> {
    return Promise.reject(this.#error);
  }
  knownActions(): readonly string[] {
    return ["read", "manage_agents"];
  }
}

class SyncThrowingAuthorizer implements IWorkspaceAuthorizer {
  authorize(): Promise<boolean> {
    throw new Error("sync boom");
  }
  knownActions(): readonly string[] {
    return ["read", "manage_agents"];
  }
}

class ResolvingAuthorizer implements IWorkspaceAuthorizer {
  readonly #result: unknown;
  constructor(result: unknown) {
    this.#result = result;
  }
  authorize(): Promise<boolean> {
    return Promise.resolve(this.#result as boolean);
  }
  knownActions(): readonly string[] {
    return ["read", "manage_agents"];
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function setup(authorizer: IWorkspaceAuthorizer): Promise<NestFastifyApplication> {
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: {
      write(): void {},
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [AgentsController, NoActionController, ClassActionController, PlainController],
    providers: [
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(new Map([["good-token", "user-1"]])),
      },
      { provide: WORKSPACE_AUTHORIZER, useValue: authorizer },
      { provide: APP_GUARD, useClass: AuthenticationGuard },
      { provide: APP_GUARD, useClass: WorkspaceAccessGuard },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  created.useGlobalFilters(new GlobalErrorFilter(logger));
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return created;
}

function grant(workspaceId: string, action: string, userId = "user-1"): IWorkspaceAccessRequest {
  return { userId, workspaceId, action };
}

function fakeWith(...grants: IWorkspaceAccessRequest[]): FakeWorkspaceAuthorizer {
  return new FakeWorkspaceAuthorizer(["read", "manage_agents"], grants);
}

describe("WorkspaceAccessGuard", () => {
  it("a workspace route without @RequireWorkspaceAction returns 403 and skips the authorizer", async () => {
    const authorizer = fakeWith(grant(WS_A, "read"));
    const nest = await setup(authorizer);

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/no-action`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(authorizer.received).toEqual([]);
  });

  it.each([
    ["a made-up id", "ws_nope"],
    ["a bare UUID without the prefix", WS_A],
    ["an uppercase UUID", `ws_${WS_A.toUpperCase()}`],
  ])("%s returns 404 VF_NOT_FOUND and skips the authorizer", async (_name, id) => {
    const authorizer = fakeWith(grant(WS_A, "read"));
    const nest = await setup(authorizer);

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/${id}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(404);
    expect(errorOf(response)["code"]).toBe("VF_NOT_FOUND");
    expect(authorizer.received).toEqual([]);
  });

  it("a workspace route without a token returns 401 and skips the authorizer", async () => {
    const authorizer = fakeWith(grant(WS_A, "read"));
    const nest = await setup(authorizer);

    const response = await nest.inject({ method: "GET", url: `/workspaces/ws_${WS_A}/agents` });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expect(authorizer.received).toEqual([]);
  });

  it("a user without a grant gets 403 and the authorizer sees the bare UUID and action", async () => {
    const authorizer = fakeWith();
    const nest = await setup(authorizer);

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(authorizer.received).toEqual([{ userId: "user-1", workspaceId: WS_A, action: "read" }]);
  });

  it("a grant on workspace A does not open workspace B", async () => {
    const nest = await setup(fakeWith(grant(WS_A, "read")));

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_B}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
  });

  it("a grant for another action does not open this action", async () => {
    const nest = await setup(fakeWith(grant(WS_A, "manage_agents")));

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
  });

  it("an authorizer that rejects with a plain Error returns 403 and hides the message", async () => {
    const nest = await setup(new RejectingAuthorizer(new Error("db down")));

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(response.body).not.toContain("db down");
  });

  it.each(["VF_NOT_FOUND", "VF_FORBIDDEN"] as const)(
    "an authorizer that rejects with DomainError %s returns 403 VF_FORBIDDEN",
    async (code) => {
      const nest = await setup(new RejectingAuthorizer(new DomainError(code, "other")));

      const response = await nest.inject({
        method: "GET",
        url: `/workspaces/ws_${WS_A}/agents`,
        headers: AUTH,
      });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    },
  );

  it("an authorizer that throws synchronously returns 403", async () => {
    const nest = await setup(new SyncThrowingAuthorizer());

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
    expect(response.body).not.toContain("sync boom");
  });

  it.each([["yes"], [1], [{}], [undefined]])(
    "an authorizer that resolves %j (not exactly true) returns 403",
    async (result) => {
      const nest = await setup(new ResolvingAuthorizer(result));

      const response = await nest.inject({
        method: "GET",
        url: `/workspaces/ws_${WS_A}/agents`,
        headers: AUTH,
      });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    },
  );

  it("the deny-all authorizer refuses a valid member request", async () => {
    const nest = await setup(new DenyAllWorkspaceAuthorizer());

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
  });

  it("a granted user gets 200 and the handler sees the bare workspace UUID", async () => {
    const nest = await setup(fakeWith(grant(WS_A, "read")));

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/agents`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(200);
    expect(asRecord(response.json())["workspaceId"]).toBe(WS_A);
  });

  it("a class-level action applies to a method without its own", async () => {
    const authorizer = fakeWith(grant(WS_A, "read"));
    const nest = await setup(authorizer);

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/members/inherited`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(200);
    expect(authorizer.received.map((r) => r.action)).toEqual(["read"]);
  });

  it("a method-level action overrides the class-level one", async () => {
    const authorizer = fakeWith(grant(WS_A, "read"));
    const nest = await setup(authorizer);

    const response = await nest.inject({
      method: "GET",
      url: `/workspaces/ws_${WS_A}/members/overridden`,
      headers: AUTH,
    });

    expect(response.statusCode).toBe(403);
    expect(authorizer.received.map((r) => r.action)).toEqual(["manage_agents"]);
  });

  it("a non-workspace route does not call the authorizer", async () => {
    const authorizer = fakeWith();
    const nest = await setup(authorizer);

    const response = await nest.inject({ method: "GET", url: "/plain", headers: AUTH });

    expect(response.statusCode).toBe(200);
    expect(authorizer.received).toEqual([]);
  });
});
