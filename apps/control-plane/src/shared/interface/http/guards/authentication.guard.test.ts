import { Controller, Get, Req } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeRequestAuthenticator } from "../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { S4_REDACT_PATHS } from "../../../infrastructure/logging/redact-paths.ts";
import { AllowUnverified } from "../decorators/allow-unverified.decorator.ts";
import { Public } from "../decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../filters/error.filter.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
  type Principal,
  type RequestAuthenticator,
} from "./authentication.guard.ts";
import { DenyAllRequestAuthenticator } from "./deny-all.authenticators.ts";

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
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

@Controller("gated")
class GatedController {
  @AllowUnverified()
  @Get("allowed")
  allowed(@Req() request: unknown): { principal: unknown } {
    return { principal: asRecord(request)["principal"] };
  }

  @Get("closed")
  closed(): { ok: boolean } {
    return { ok: true };
  }
}

@AllowUnverified()
@Controller("allowed-class")
class AllowedClassController {
  @Get()
  index(): { ok: boolean } {
    return { ok: true };
  }
}

class ThrowingAuthenticator implements RequestAuthenticator {
  readonly #error: Error;
  constructor(error: Error) {
    this.#error = error;
  }
  authenticate(): Promise<Principal> {
    return Promise.reject(this.#error);
  }
}

class SyncThrowingAuthenticator implements RequestAuthenticator {
  authenticate(): Promise<Principal> {
    throw new Error("sync boom");
  }
}

class ResolvingAuthenticator implements RequestAuthenticator {
  readonly #result: unknown;
  constructor(result: unknown) {
    this.#result = result;
  }
  authenticate(): Promise<Principal> {
    return Promise.resolve(this.#result as Principal);
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function setup(
  authenticator: RequestAuthenticator,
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
    controllers: [
      MixedController,
      PublicClassController,
      WhoAmIController,
      GatedController,
      AllowedClassController,
    ],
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
    expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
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
      expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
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
    expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
  });

  it("an authenticator that rejects with a plain Error returns 401 and hides the message", async () => {
    const { nest } = await setup(new ThrowingAuthenticator(new Error("db down")));

    const response = await nest.inject({
      method: "GET",
      url: "/mixed/closed",
      headers: { authorization: "Bearer some-token" },
    });

    expect(response.statusCode).toBe(401);
    expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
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
    expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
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
    expect(asRecord(response.json())["code"]).toBe("VF_TOKEN_EXPIRED");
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
      expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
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
    expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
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

describe("AuthenticationGuard email verification gate", () => {
  const AUTH = { authorization: "Bearer some-token" };

  it("an unverified principal gets 403 VF_EMAIL_NOT_VERIFIED on an unmarked route", async () => {
    const { nest } = await setup(
      new FakeRequestAuthenticator(new Map([["some-token", "user-1"]]), new Set(["some-token"])),
    );

    const response = await nest.inject({ method: "GET", url: "/gated/closed", headers: AUTH });

    expect(response.statusCode).toBe(403);
    expect(asRecord(response.json())["code"]).toBe("VF_EMAIL_NOT_VERIFIED");
  });

  const notExactlyTrue: [string, Record<string, unknown>][] = [
    ["missing", { userId: "user-1" }],
    ["false", { userId: "user-1", emailVerified: false }],
    ['"true"', { userId: "user-1", emailVerified: "true" }],
    ["1", { userId: "user-1", emailVerified: 1 }],
    ["null", { userId: "user-1", emailVerified: null }],
  ];

  it.each(notExactlyTrue)(
    "a principal whose emailVerified is %s is treated as unverified (403 on an unmarked route)",
    async (_name, result) => {
      const { nest } = await setup(new ResolvingAuthenticator(result));

      const response = await nest.inject({ method: "GET", url: "/gated/closed", headers: AUTH });

      expect(response.statusCode).toBe(403);
      expect(asRecord(response.json())["code"]).toBe("VF_EMAIL_NOT_VERIFIED");
    },
  );

  it.each(notExactlyTrue)(
    "a principal whose emailVerified is %s passes on an @AllowUnverified route as unverified",
    async (_name, result) => {
      const { nest } = await setup(new ResolvingAuthenticator(result));

      const response = await nest.inject({ method: "GET", url: "/gated/allowed", headers: AUTH });

      expect(response.statusCode).toBe(200);
      expect(asRecord(response.json())["principal"]).toEqual({
        userId: "user-1",
        emailVerified: false,
      });
    },
  );

  it("an unverified principal passes on an @AllowUnverified route", async () => {
    const { nest } = await setup(
      new FakeRequestAuthenticator(new Map([["some-token", "user-1"]]), new Set(["some-token"])),
    );

    const response = await nest.inject({ method: "GET", url: "/gated/allowed", headers: AUTH });

    expect(response.statusCode).toBe(200);
    expect(asRecord(response.json())["principal"]).toEqual({
      userId: "user-1",
      emailVerified: false,
    });
  });

  it("@AllowUnverified on one method does not open its unmarked sibling", async () => {
    const { nest } = await setup(
      new FakeRequestAuthenticator(new Map([["some-token", "user-1"]]), new Set(["some-token"])),
    );

    const allowed = await nest.inject({ method: "GET", url: "/gated/allowed", headers: AUTH });
    const closed = await nest.inject({ method: "GET", url: "/gated/closed", headers: AUTH });

    expect(allowed.statusCode).toBe(200);
    expect(closed.statusCode).toBe(403);
  });

  it("a class marked @AllowUnverified lets an unverified principal through", async () => {
    const { nest } = await setup(
      new FakeRequestAuthenticator(new Map([["some-token", "user-1"]]), new Set(["some-token"])),
    );

    const response = await nest.inject({ method: "GET", url: "/allowed-class", headers: AUTH });

    expect(response.statusCode).toBe(200);
  });

  it("a verified principal passes on an unmarked route and on a marked one, with emailVerified true", async () => {
    const { nest } = await setup(fakeWith("some-token", "user-1"));

    const closed = await nest.inject({ method: "GET", url: "/gated/closed", headers: AUTH });
    const allowed = await nest.inject({ method: "GET", url: "/gated/allowed", headers: AUTH });

    expect(closed.statusCode).toBe(200);
    expect(allowed.statusCode).toBe(200);
    expect(asRecord(allowed.json())["principal"]).toEqual({
      userId: "user-1",
      emailVerified: true,
    });
  });

  it("a missing userId is still 401 (before any verified check), even on an unmarked route", async () => {
    const { nest } = await setup(new ResolvingAuthenticator({ emailVerified: false }));

    const response = await nest.inject({ method: "GET", url: "/gated/closed", headers: AUTH });

    expect(response.statusCode).toBe(401);
    expect(asRecord(response.json())["code"]).toBe("VF_UNAUTHENTICATED");
  });
});
