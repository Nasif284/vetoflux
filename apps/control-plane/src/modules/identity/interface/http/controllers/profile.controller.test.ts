import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakePasswordHasher } from "../../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { IS_PUBLIC_KEY } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { UPDATE_USER_PROFILE } from "../../../application/ports/use-cases/update-user-profile.use-case.port.ts";
import { UpdateUserProfileUseCase } from "../../../application/use-cases/update-user-profile.use-case.ts";
import { User } from "../../../domain/entities/user.entity.ts";
import { DisplayName } from "../../../domain/value-objects/display-name.value-object.ts";
import { ProfileController } from "./profile.controller.ts";

const T0 = new Date("2026-12-22T10:00:00Z");
const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55";
const GONE_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99";
const PUBLIC_USER_ID = "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f55";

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

function errorOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(asRecord(response.json())["error"]);
}

async function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const user = User.registerWithPassword({
    id: UserId.create(USER_ID),
    email: EmailAddress.create("ada@example.com"),
    displayName: DisplayName.create("Ada Lovelace"),
    passwordHash: new FakePasswordHasher().seed("a long enough password"),
    securityStamp: "stamp-1",
    now: T0,
  });
  store.users.set(user.id.value, user);
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: { write: (): void => undefined },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [ProfileController],
    providers: [
      { provide: UPDATE_USER_PROFILE, useValue: new UpdateUserProfileUseCase({ transaction }) },
      {
        provide: REQUEST_AUTHENTICATOR,
        useValue: new FakeRequestAuthenticator(
          new Map([
            ["good-token", USER_ID],
            ["gone-token", GONE_USER_ID],
          ]),
        ),
      },
      { provide: APP_GUARD, useClass: AuthenticationGuard },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
      { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;

  function patch(
    payload: Record<string, unknown>,
    token: string | null = "good-token",
  ): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> =
      token === null ? {} : { authorization: `Bearer ${token}` };
    return created.inject({ method: "PATCH", url: "/me", headers, payload });
  }

  function storedUser(): User {
    const stored = store.users.get(USER_ID);
    if (stored === undefined) {
      throw new Error("expected the stored user");
    }
    return stored;
  }

  return { patch, storedUser };
}

describe("ProfileController: PATCH /me", () => {
  it("answers 401 VF_UNAUTHENTICATED without a token and changes nothing", async () => {
    const { patch, storedUser } = await setup();

    const response = await patch({ displayName: "Ada King", version: 1 }, null);

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expect(storedUser().displayName.value).toBe("Ada Lovelace");
  });

  it("answers 400 VF_VALIDATION_FAILED for an unknown field (email) and changes nothing", async () => {
    const { patch, storedUser } = await setup();

    const response = await patch({
      displayName: "Ada King",
      version: 1,
      email: "mallory@example.com",
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(storedUser().email.value).toBe("ada@example.com");
    expect(storedUser().displayName.value).toBe("Ada Lovelace");
  });

  it("answers 400 VF_VALIDATION_FAILED for a missing, zero or fractional version", async () => {
    const { patch } = await setup();

    for (const payload of [
      { displayName: "Ada King" },
      { displayName: "Ada King", version: 0 },
      { displayName: "Ada King", version: 1.5 },
      { displayName: "Ada King", version: "1" },
    ]) {
      const response = await patch(payload);
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    }
  });

  it("answers 400 VF_VALIDATION_FAILED for an empty, over-long or control-character name", async () => {
    const { patch, storedUser } = await setup();

    for (const displayName of ["   ", "a".repeat(101), "Ada\u0000King"]) {
      const response = await patch({ displayName, version: 1 });
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    }
    expect(storedUser().displayName.value).toBe("Ada Lovelace");
  });

  it("answers 409 VF_VERSION_CONFLICT for a stale version and changes nothing", async () => {
    const { patch, storedUser } = await setup();

    const response = await patch({ displayName: "Ada King", version: 7 });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_VERSION_CONFLICT");
    expect(storedUser().displayName.value).toBe("Ada Lovelace");
  });

  it("answers 401 VF_UNAUTHENTICATED when the signed-in user no longer exists", async () => {
    const { patch } = await setup();

    const response = await patch({ displayName: "Ada King", version: 1 }, "gone-token");

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
  });

  it("answers 200 with only id, email, displayName and the next version", async () => {
    const { patch, storedUser } = await setup();

    const response = await patch({ displayName: "  Ada King  ", version: 1 });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      statusCode: 200,
      message: "Profile updated.",
      data: {
        id: PUBLIC_USER_ID,
        email: "ada@example.com",
        displayName: "Ada King",
        version: storedUser().version,
      },
    });
    expect(storedUser().version).toBeGreaterThan(1);
  });

  it("answers 200 with the same version, writing nothing, for the stored name", async () => {
    const { patch, storedUser } = await setup();

    const response = await patch({ displayName: "Ada Lovelace", version: 1 });

    expect(response.statusCode).toBe(200);
    expect(asRecord(asRecord(response.json())["data"])["version"]).toBe(1);
    expect(storedUser().version).toBe(1);
  });
});

describe("ProfileController metadata", () => {
  it("is not public, as a class or on its route", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, ProfileController)).toBeUndefined();
    const update: unknown = Object.getOwnPropertyDescriptor(
      ProfileController.prototype,
      "update",
    )?.value;
    expect(typeof update).toBe("function");
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, update as object)).toBeUndefined();
  });
});
