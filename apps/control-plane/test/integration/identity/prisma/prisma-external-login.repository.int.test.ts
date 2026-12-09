import { isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { ExternalLogin } from "../../../../src/modules/identity/domain/entities/external-login.entity.ts";
import { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import { PrismaExternalLoginRepository } from "../../../../src/modules/identity/infrastructure/prisma/repositories/prisma-external-login.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";
const GOOGLE_SUB = "112233445566778899001";
const OTHER_GOOGLE_SUB = "998877665544332211002";
const NOW = new Date("2026-12-08T10:00:00.000Z");

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function loginId(n: number): string {
  return `0190a1b2-0000-7000-8000-${(0x3000 + n).toString(16).padStart(12, "0")}`;
}

function buildLogin(n: number, userId: string, providerUserId: string): ExternalLogin {
  return ExternalLogin.create({
    id: loginId(n),
    userId: UserId.create(userId),
    provider: "google",
    providerUserId,
    now: NOW,
  });
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now())`;
}

// Inserts the row directly as the superuser, so these tests do not depend on `add`.
function seedLogin(admin: PrismaClient, login: ExternalLogin): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO user_external_logins (id, user_id, provider, provider_user_id)
    VALUES (${login.id}::uuid, ${login.userId.value}::uuid, ${login.provider},
            ${login.providerUserId})`;
}

interface StoredLogin {
  id: string;
  userId: string;
  provider: string;
  providerUserId: string;
}

function readLogins(admin: PrismaClient): Promise<StoredLogin[]> {
  return admin.$queryRaw<StoredLogin[]>`
    SELECT id::text AS "id", user_id::text AS "userId", provider,
           provider_user_id AS "providerUserId"
    FROM user_external_logins ORDER BY id`;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("PrismaExternalLoginRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"), 4);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
    await seedUser(admin, USER_A, EMAIL_A);
    await seedUser(admin, USER_B, EMAIL_B);
  });

  function addAs(userId: string, login: ExternalLogin): Promise<void> {
    return withUser(app, userId, (tx) => new PrismaExternalLoginRepository(tx).add(login));
  }

  it("add stores the login", async () => {
    await addAs(USER_A, buildLogin(1, USER_A, GOOGLE_SUB));

    const stored = await readLogins(admin);
    expect(stored).toEqual([
      { id: loginId(1), userId: USER_A, provider: "google", providerUserId: GOOGLE_SUB },
    ]);
  });

  it("add refuses a Google account already linked to another user with VF_CONFLICT", async () => {
    await seedLogin(admin, buildLogin(1, USER_B, GOOGLE_SUB));

    const error = await rejectionOf(addAs(USER_A, buildLogin(2, USER_A, GOOGLE_SUB)));

    expect(isDomainError(error) && error.code === "VF_CONFLICT").toBe(true);
    expect(error instanceof Error ? error.message : "").not.toContain(GOOGLE_SUB);
    expect(await readLogins(admin)).toHaveLength(1);
  });

  it("add refuses a second Google login for the same user with VF_CONFLICT", async () => {
    await seedLogin(admin, buildLogin(1, USER_A, GOOGLE_SUB));

    const error = await rejectionOf(addAs(USER_A, buildLogin(2, USER_A, OTHER_GOOGLE_SUB)));

    expect(isDomainError(error) && error.code === "VF_CONFLICT").toBe(true);
    expect(error instanceof Error ? error.message : "").not.toContain(OTHER_GOOGLE_SUB);
    expect(await readLogins(admin)).toHaveLength(1);
  });

  it("add of a login for another user fails under RLS and is not VF_CONFLICT", async () => {
    const error = await rejectionOf(addAs(USER_A, buildLogin(1, USER_B, GOOGLE_SUB)));

    expect(isDomainError(error) && error.code === "VF_CONFLICT").toBe(false);
    expect(await readLogins(admin)).toEqual([]);
  });

  it("add of an existing id is not reported as VF_CONFLICT", async () => {
    await seedLogin(admin, buildLogin(1, USER_A, GOOGLE_SUB));

    const error = await rejectionOf(addAs(USER_B, buildLogin(1, USER_B, OTHER_GOOGLE_SUB)));

    expect(isDomainError(error) && error.code === "VF_CONFLICT").toBe(false);
    expect(await readLogins(admin)).toHaveLength(1);
  });
});
