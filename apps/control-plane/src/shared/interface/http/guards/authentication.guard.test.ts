import { Controller, Get, Req } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeRequestAuthenticator } from "../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { S4_REDACT_PATHS } from "../../../infrastructure/logging/redact-paths.ts";
import { Public } from "../decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../filters/error.filter.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
  type IPrincipal,
  type IRequestAuthenticator,
} from "./authentication.guard.ts";
import { DenyAllRequestAuthenticator } from "./deny-all.authenticators.ts";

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

@Controller("mixed")
class MixedController {
  @Public()
  @Get("open")
  open(): { ok: boolean } {
    return { ok: true };
  }

  @Get("closed")
  closed(): { ok: boolean } {
    return { ok: true };
  }
}

@Public()
@Controller("public-class")
class PublicClassController {
  @Get()
  index(): { ok: boolean } {
    return { ok: true };
  }
}

@Controller("whoami")
class WhoAmIController {
  @Get()
  whoAmI(@Req() request: unknown): { userId: unknown } {
    return { userId: asRecord(asRecord(request)["principal"])["userId"] };
  }
}

@Controller("principal")
class PrincipalController {
  @Get()
  principal(@Req() request: unknown): { principal: unknown } {
    return { principal: asRecord(request)["principal"] };
  }
}

class ThrowingAuthenticator implements IRequestAuthenticator {
  readonly #error: Error;
  constructor(error: Error) {
    this.#error = error;
  }
  authenticate(): Promise<IPrincipal> {
    return Promise.reject(this.#error);
  }
}

class SyncThrowingAuthenticator implements IRequestAuthenticator {
  authenticate(): Promise<IPrincipal> {
    throw new Error("sync boom");
  }
}

class ResolvingAuthenticator implements IRequestAuthenticator {
  readonly #result: unknown;
  constructor(result: unknown) {
    this.#result = result;
  }
  authenticate(): Promise<IPrincipal> {
    return Promise.resolve(this.#result as IPrincipal);
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function setup(
  authenticator: IRequestAuthenticator,
): Promise<{ nest: NestFastifyApplication; raw: string[] }> {
  const raw: string[] = [];
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: {
      write(line: string): void {
        raw.push(line);
      },
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [MixedController, PublicClassController, WhoAmIController, PrincipalController],
    providers: [
      { provide: REQUEST_AUTHENTICATOR, useValue: authenticator },
      { provide: APP_GUARD, useClass: AuthenticationGuard },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  created.useGlobalFilters(new GlobalErrorFilter(logger));
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return { nest: created, raw };
}

function fakeWith(token: string, userId: string): FakeRequestAuthenticator {
  return new FakeRequestAuthenticator(new Map([[token, userId]]));
}

describe("AuthenticationGuard", () => {
  it("a protected route without an Authorization header returns 401 VF_UNAUTHENTICATED", async () => {
    const authenticator = fakeWith("good-token", "user-1");
    const { nest } = await setup(authenticator);

    const response = await nest.inject({ method: "GET", url: "/mixed/closed" });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expect(authenticator.received).toEqual([]);
  });

  it.each([
    "Basic dXNlcjpwYXNz",
    "Bearer",
    "Bearer ",
    "Bearer  two-spaces",
    "Bearer a b",
    "Token abc",
    "",
  ])(
    "a malformed Authorization header %j returns 401 without calling the authenticator",
    async (header) => {
      const authenticator = fakeWith("good-token", "user-1");
      const { nest } = await setup(authenticator);

      const response = await nest.inject({
        method: "GET",
        url: "/mixed/closed",
        headers: { authorization: header },
      });

      expect(response.statusCode).toBe(401);
      expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
      expect(authenticator.received).toEqual([]);
    },
  );

  it("with the deny-all authenticator a valid-looking token returns 401", async () => {
    const { nest } = await setup(new DenyAllRequestAuthenticator());

    const response = await nest.inject({
      method: "GET",
      url: "/mixed/closed",
      headers: { authorization: "Bearer abc.def.ghi" },
    });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
  });

  it("an authenticator that rejects with a plain Error returns 401 and hides the message", async () => {
    const { nest } = await setup(new ThrowingAuthenticator(new Error("db down")));

    const response = await nest.inject({
      method: "GET",
      url: "/mixed/closed",
      headers: { authorization: "Bearer some-token" },
    });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expect(response.body).not.toContain("db down");
  });

  it("an authenticator that throws synchronously returns 401", async () => {
    const { nest } = await setup(new SyncThrowingAuthenticator());

    const response = await nest.inject({
      method: "GET",
      url: "/mixed/closed",
      headers: { authorization: "Bearer some-token" },
    });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expect(response.body).not.toContain("sync boom");
  });

  it("VF_TOKEN_EXPIRED from the authenticator passes through", async () => {
    const { nest } = await setup(
      new ThrowingAuthenticator(new DomainError("VF_TOKEN_EXPIRED", "Token expired")),
    );

    const response = await nest.inject({
      method: "GET",
      url: "/mixed/closed",
      headers: { authorization: "Bearer some-token" },
    });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_TOKEN_EXPIRED");
  });

  it.each(["VF_FORBIDDEN", "VF_NOT_FOUND"] as const)(
    "a %s from the authenticator becomes 401 VF_UNAUTHENTICATED",
    async (code) => {
      const { nest } = await setup(new ThrowingAuthenticator(new DomainError(code, "other")));

      const response = await nest.inject({
        method: "GET",
        url: "/mixed/closed",
        headers: { authorization: "Bearer some-token" },
      });

      expect(response.statusCode).toBe(401);
      expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    },
  );

  it.each([
    ["an empty userId", { userId: "" }],
    ["no userId", {}],
  ])("an authenticator that resolves %s returns 401", async (_name, result) => {
    const { nest } = await setup(new ResolvingAuthenticator(result));

    const response = await nest.inject({
      method: "GET",
      url: "/whoami",
      headers: { authorization: "Bearer some-token" },
    });

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
  });

  it("a @Public method works without a token and does not call the authenticator", async () => {
    const authenticator = fakeWith("good-token", "user-1");
    const { nest } = await setup(authenticator);

    const response = await nest.inject({ method: "GET", url: "/mixed/open" });

    expect(response.statusCode).toBe(200);
    expect(authenticator.received).toEqual([]);
  });

  it("a class marked @Public works without a token", async () => {
    const authenticator = fakeWith("good-token", "user-1");
    const { nest } = await setup(authenticator);

    const response = await nest.inject({ method: "GET", url: "/public-class" });

    expect(response.statusCode).toBe(200);
    expect(authenticator.received).toEqual([]);
  });

  it("a @Public route ignores a bad Authorization header", async () => {
    const authenticator = fakeWith("good-token", "user-1");
    const { nest } = await setup(authenticator);

    const response = await nest.inject({
      method: "GET",
      url: "/mixed/open",
      headers: { authorization: "Basic dXNlcjpwYXNz" },
    });

    expect(response.statusCode).toBe(200);
  });

  it("@Public on one method does not open its protected sibling", async () => {
    const { nest } = await setup(fakeWith("good-token", "user-1"));

    const response = await nest.inject({ method: "GET", url: "/mixed/closed" });

    expect(response.statusCode).toBe(401);
  });

  it("a valid token returns 200, sets the principal and passes the bare token", async () => {
    const authenticator = fakeWith("good-token", "user-1");
    const { nest } = await setup(authenticator);

    const response = await nest.inject({
      method: "GET",
      url: "/whoami",
      headers: { authorization: "Bearer good-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(asRecord(response.json())["userId"]).toBe("user-1");
    expect(authenticator.received).toEqual(["good-token"]);
  });

  it("the Bearer scheme is case-insensitive", async () => {
    const { nest } = await setup(fakeWith("good-token", "user-1"));

    const response = await nest.inject({
      method: "GET",
      url: "/whoami",
      headers: { authorization: "bearer good-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(asRecord(response.json())["userId"]).toBe("user-1");
  });

  it("the Authorization value never appears in a log line", async () => {
    const { nest, raw } = await setup(fakeWith("good-token", "user-1"));

    await nest.inject({
      method: "GET",
      url: "/whoami",
      headers: { authorization: "Bearer bad-token-xyz" },
    });
    await nest.inject({
      method: "GET",
      url: "/whoami",
      headers: { authorization: "Bearer good-token" },
    });

    const logged = raw.join("");
    expect(logged).not.toContain("bad-token-xyz");
    expect(logged).not.toContain("good-token");
  });
});

describe("AuthenticationGuard principal", () => {
  const AUTH = { authorization: "Bearer some-token" };

  it("a principal with only a userId passes a protected route", async () => {
    const { nest } = await setup(new ResolvingAuthenticator({ userId: "user-1" }));

    const response = await nest.inject({ method: "GET", url: "/principal", headers: AUTH });

    expect(response.statusCode).toBe(200);
    expect(asRecord(response.json())["principal"]).toEqual({ userId: "user-1" });
  });

  it("the request principal keeps only the userId, whatever else the authenticator returns", async () => {
    const { nest } = await setup(
      new ResolvingAuthenticator({ userId: "user-1", emailVerified: false, role: "owner" }),
    );

    const response = await nest.inject({ method: "GET", url: "/principal", headers: AUTH });

    expect(response.statusCode).toBe(200);
    expect(asRecord(response.json())["principal"]).toEqual({ userId: "user-1" });
  });
});
