import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import {
  dataOf,
  type IErrorBody,
  type ITestUser,
  WorkspaceWorld,
} from "./fixtures/workspace-e2e.fixtures.ts";

interface IMeBody {
  user: { id: string; email: string; displayName: string; version: number };
}

interface IProfileBody {
  id: string;
  email: string;
  displayName: string;
  version: number;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

describe("profile e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  const apps: NestFastifyApplication[] = [];
  let admin: PrismaClient;
  let world: WorkspaceWorld;

  async function me(user: ITestUser): Promise<IMeBody["user"]> {
    const response = await world.request(user, "GET", "/me");
    expect(response.statusCode).toBe(200);
    return dataOf<IMeBody>(response).user;
  }

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    const app = await aTestApp().withConfig(config).build();
    apps.push(app);
    world = new WorkspaceWorld(app, admin, config);
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("PATCH /me without a token answers 401", async () => {
    const response = await world.request(null, "PATCH", "/me", {
      payload: { displayName: "Nobody", version: 1 },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json<IErrorBody>().error.code).toBe("VF_UNAUTHENTICATED");
  });

  it("PATCH /me with a stale version answers 409 and changes nothing", async () => {
    const user = await world.signUp();
    const before = await me(user);

    const response = await world.request(user, "PATCH", "/me", {
      payload: { displayName: "Stale Rename", version: before.version + 5 },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json<IErrorBody>().error.code).toBe("VF_VERSION_CONFLICT");
    expect(await me(user)).toEqual(before);
  });

  it("PATCH /me happy path answers 200 with the next version, visible in GET /me", async () => {
    const user = await world.signUp();
    const before = await me(user);

    const response = await world.request(user, "PATCH", "/me", {
      payload: { displayName: "  Ada King  ", version: before.version },
    });

    expect(response.statusCode).toBe(200);
    const profile = dataOf<IProfileBody>(response);
    expect(profile).toEqual({
      id: user.publicId,
      email: user.email,
      displayName: "Ada King",
      version: before.version + 1,
    });
    expect(Object.keys(response.json<Record<string, unknown>>()).sort()).toEqual([
      "data",
      "message",
      "statusCode",
    ]);
    expect(await me(user)).toEqual({
      ...before,
      displayName: "Ada King",
      version: profile.version,
    });
  });

  it("PATCH /me with the stored name answers 200 with the same version", async () => {
    const user = await world.signUp();
    const before = await me(user);

    const response = await world.request(user, "PATCH", "/me", {
      payload: { displayName: before.displayName, version: before.version },
    });

    expect(response.statusCode).toBe(200);
    expect(dataOf<IProfileBody>(response).version).toBe(before.version);
    expect(await me(user)).toEqual(before);
  });

  it("PATCH /me with an unknown field (email) answers 400 and changes nothing", async () => {
    const user = await world.signUp();
    const before = await me(user);

    const response = await world.request(user, "PATCH", "/me", {
      payload: { displayName: "Renamed", version: before.version, email: "mallory@example.com" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<IErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
    expect(await me(user)).toEqual(before);
  });

  it("PATCH /me changes only the caller's own profile", async () => {
    const ada = await world.signUp();
    const grace = await world.signUp();
    const graceBefore = await me(grace);
    const adaBefore = await me(ada);

    const response = await world.request(ada, "PATCH", "/me", {
      payload: { displayName: "Only Ada", version: adaBefore.version },
    });

    expect(response.statusCode).toBe(200);
    expect(dataOf<IProfileBody>(response).id).toBe(ada.publicId);
    expect(await me(grace)).toEqual(graceBefore);
  });
});
