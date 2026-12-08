import { isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { FixedClock } from "../../fakes/identity/services/fixed-clock.ts";
import { FakeOpaqueTokenFactory } from "../../fakes/identity/services/fake-opaque-token-factory.ts";
import { SequentialIdGenerator } from "../../fakes/identity/services/sequential-id-generator.ts";
import { ResendVerificationEmail } from "../../../src/modules/identity/application/use-cases/resend-verification-email.use-case.ts";
import { PrismaIdentityTransaction } from "../../../src/modules/identity/infrastructure/prisma/prisma-identity-transaction.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";

const USER_ID = "0190a1b2-0000-7000-8000-00000000000a";
const EMAIL = "alice@example.com";
const NOW = new Date("2026-12-08T10:00:00.000Z");
const MS_PER_MINUTE = 60_000;
const PAYLOAD_KEY = new Uint8Array(32).fill(7);

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function seedUnverifiedUser(admin: PrismaClient): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, updated_at)
    VALUES (${USER_ID}::uuid, ${EMAIL}::citext, 'Test User', 'stamp', now())`;
}

// Hashes use fill values far from the fake token factory's (1, 2, ...), so they never collide.
function seedVerifyToken(admin: PrismaClient, n: number, minutesAgo: number): Promise<number> {
  const id = `0190a1b2-0000-7000-8000-${(0x5000 + n).toString(16).padStart(12, "0")}`;
  const createdAt = new Date(NOW.getTime() - minutesAgo * MS_PER_MINUTE);
  return admin.$executeRaw`
    INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, created_at)
    VALUES (${id}::uuid, ${USER_ID}::uuid, 'email_verify',
            ${Buffer.from(new Uint8Array(32).fill(200 + n))},
            ${new Date(NOW.getTime() + 60 * MS_PER_MINUTE)}::timestamptz,
            ${createdAt}::timestamptz)`;
}

async function countOf(admin: PrismaClient, table: "tokens" | "outbox"): Promise<number> {
  const rows =
    table === "tokens"
      ? await admin.$queryRaw<{ count: bigint }[]>`
          SELECT count(*) AS "count" FROM user_action_tokens WHERE purpose = 'email_verify'`
      : await admin.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" FROM email_outbox`;
  return Number(rows[0]?.count);
}

describe("ResendVerificationEmail with Postgres", () => {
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
  });

  it("two concurrent resends with 2 verify tokens in the last hour give one success and one VF_RATE_LIMITED", async () => {
    await seedUnverifiedUser(admin);
    await seedVerifyToken(admin, 1, 30);
    await seedVerifyToken(admin, 2, 10);
    const ids = new SequentialIdGenerator();
    const resend = new ResendVerificationEmail({
      transaction: new PrismaIdentityTransaction(app, {
        emailPayloadKey: PAYLOAD_KEY,
        newId: () => ids.newId(),
      }),
      tokens: new FakeOpaqueTokenFactory(),
      ids,
      clock: new FixedClock(NOW),
      settings: { dashboardOrigin: "https://app.vetoflux.test", verifyEmailPath: "/verify-email" },
    });

    const results = await Promise.allSettled([
      resend.execute({ userId: USER_ID, ip: null }),
      resend.execute({ userId: USER_ID, ip: null }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason: unknown = rejected[0]?.reason;
    expect(isDomainError(reason) && reason.code === "VF_RATE_LIMITED").toBe(true);
    expect(await countOf(admin, "tokens")).toBe(3);
    expect(await countOf(admin, "outbox")).toBe(1);
  });
});
