import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { EmailAddress } from "../../../../src/modules/identity/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import { PrismaIdentityLookupRepository } from "../../../../src/modules/identity/infrastructure/prisma/repositories/prisma-identity-lookup.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const LOGIN_A = "0190a1b2-0000-7000-8000-0000000001a0";
const REFRESH_A = "0190a1b2-0000-7000-8000-0000000002a0";
const ACTION_A = "0190a1b2-0000-7000-8000-0000000003a0";

const HASH_A_HEX = "aa".repeat(32);
const HASH_UNKNOWN_HEX = "bb".repeat(32);
const DAY_MS = 24 * 60 * 60 * 1000;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function tokenHash(hex: string): TokenHash {
  return TokenHash.create(Uint8Array.from(Buffer.from(hex, "hex")));
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY_MS);
}

function insertUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now(), 1)`;
}

// The lookups run with no app.user_id, so these rows are invisible to s4_app except through
// the SECURITY DEFINER functions.
describe("PrismaIdentityLookupRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let lookups: PrismaIdentityLookupRepository;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    const app = createPrismaClient(requireUrl(urls, "s4_app"));
    clients.push(admin, app);
    lookups = new PrismaIdentityLookupRepository(app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
    await insertUser(admin, USER_A, "Alice@Example.com");
    await insertUser(admin, USER_B, "bob@example.com");
  });

  it("findUserIdByEmail finds the user in any letter case and returns null for an unknown email", async () => {
    const found = await lookups.findUserIdByEmail(EmailAddress.create("aLiCe@EXAMPLE.com"));
    const unknown = await lookups.findUserIdByEmail(EmailAddress.create("nobody@example.com"));

    expect(found?.value).toBe(USER_A);
    expect(unknown).toBeNull();
  });

  it("findUserIdByRefreshTokenHash returns the owner for a revoked token and null for an unknown hash", async () => {
    await admin.$executeRaw`
      INSERT INTO refresh_tokens (id, user_id, token_hash, family_id, expires_at, family_expires_at, revoked_at)
      VALUES (${REFRESH_A}::uuid, ${USER_A}::uuid, decode(${HASH_A_HEX}, 'hex'), ${REFRESH_A}::uuid,
              ${daysFromNow(14)}::timestamptz, ${daysFromNow(30)}::timestamptz, now())`;

    const found = await lookups.findUserIdByRefreshTokenHash(tokenHash(HASH_A_HEX));
    const unknown = await lookups.findUserIdByRefreshTokenHash(tokenHash(HASH_UNKNOWN_HEX));

    expect(found?.value).toBe(USER_A);
    expect(unknown).toBeNull();
  });

  it("findUserIdByActionTokenHash returns the owner for a used token and null for an unknown hash", async () => {
    await admin.$executeRaw`
      INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, used_at)
      VALUES (${ACTION_A}::uuid, ${USER_A}::uuid, 'password_reset', decode(${HASH_A_HEX}, 'hex'),
              ${daysFromNow(1)}::timestamptz, now())`;

    const found = await lookups.findUserIdByActionTokenHash(tokenHash(HASH_A_HEX));
    const unknown = await lookups.findUserIdByActionTokenHash(tokenHash(HASH_UNKNOWN_HEX));

    expect(found?.value).toBe(USER_A);
    expect(unknown).toBeNull();
  });

  it("findUserIdByExternalLogin returns the linked user and null for a different subject", async () => {
    await admin.$executeRaw`
      INSERT INTO user_external_logins (id, user_id, provider, provider_user_id)
      VALUES (${LOGIN_A}::uuid, ${USER_A}::uuid, 'google', 'google-sub-a')`;

    const found = await lookups.findUserIdByExternalLogin("google", "google-sub-a");
    const otherSubject = await lookups.findUserIdByExternalLogin("google", "google-sub-b");

    expect(found?.value).toBe(USER_A);
    expect(otherSubject).toBeNull();
  });
});
