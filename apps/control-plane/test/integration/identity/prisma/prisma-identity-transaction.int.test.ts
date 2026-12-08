import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { ActionToken } from "../../../../src/modules/identity/domain/entities/action-token.entity.ts";
import { User } from "../../../../src/modules/identity/domain/entities/user.entity.ts";
import { ActionTokenPurpose } from "../../../../src/modules/identity/domain/value-objects/action-token-purpose.value-object.ts";
import { DisplayName } from "../../../../src/modules/identity/domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../src/modules/identity/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../../../src/modules/identity/domain/value-objects/password-hash.value-object.ts";
import { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import { PrismaIdentityTransaction } from "../../../../src/modules/identity/infrastructure/prisma/prisma-identity-transaction.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { newUuidV7 } from "../../../../src/shared/infrastructure/system/uuidv7.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";
const HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$aGFzaC1hLWhhc2gtYQ";
const NOW = new Date("2026-12-08T10:00:00.000Z");
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const TOKEN_ID = "0190a1b2-0000-7000-8000-000000004001";
const EMAIL_VERIFY = ActionTokenPurpose.create("email_verify");

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function newUser(id: string, email: string): User {
  return User.registerWithPassword({
    id: UserId.create(id),
    email: EmailAddress.create(email),
    displayName: DisplayName.create("Test User"),
    passwordHash: PasswordHash.create(HASH),
    securityStamp: "stamp",
    now: NOW,
  });
}

function newVerifyToken(userId: string): ActionToken {
  return ActionToken.issue({
    id: TOKEN_ID,
    userId: UserId.create(userId),
    purpose: EMAIL_VERIFY,
    tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
    requestedIp: null,
    now: NOW,
  });
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now())`;
}

async function countRows(admin: PrismaClient, table: string): Promise<number> {
  const queries: Record<string, Promise<{ count: bigint }[]>> = {
    users: admin.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" FROM users`,
    user_action_tokens: admin.$queryRaw<
      { count: bigint }[]
    >`SELECT count(*) AS "count" FROM user_action_tokens`,
    email_outbox: admin.$queryRaw<
      { count: bigint }[]
    >`SELECT count(*) AS "count" FROM email_outbox`,
  };
  const rows = await queries[table];
  return Number(rows?.[0]?.count);
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("PrismaIdentityTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let singleConnectionApp: PrismaClient;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  function transactionOn(prisma: PrismaClient): PrismaIdentityTransaction {
    return new PrismaIdentityTransaction(prisma, {
      emailPayloadKey: PAYLOAD_KEY,
      newId: newUuidV7,
    });
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"), 4);
    singleConnectionApp = connect(requireUrl(urls, "s4_app"), 1);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
  });

  it("asUser commits the work when it resolves", async () => {
    const user = newUser(USER_A, EMAIL_A);

    await transactionOn(app).asUser(user.id, (repositories) => repositories.users.add(user));

    expect(await countRows(admin, "users")).toBe(1);
  });

  it("asUser rolls back everything when the work rejects", async () => {
    const user = newUser(USER_A, EMAIL_A);
    const failure = new Error("work failed");

    const error = await rejectionOf(
      transactionOn(app).asUser(user.id, async (repositories) => {
        await repositories.users.add(user);
        await repositories.actionTokens.add(newVerifyToken(USER_A));
        throw failure;
      }),
    );

    expect(error).toBe(failure);
    expect(await countRows(admin, "users")).toBe(0);
    expect(await countRows(admin, "user_action_tokens")).toBe(0);
  });

  it("asUser sets app.user_id, so the repositories see only that user's rows", async () => {
    await seedUser(admin, USER_A, EMAIL_A);
    await seedUser(admin, USER_B, EMAIL_B);
    const idA = UserId.create(USER_A);
    const idB = UserId.create(USER_B);

    const { other, own } = await transactionOn(app).asUser(idA, async (repositories) => ({
      other: await repositories.users.findById(idB),
      own: await repositories.users.findById(idA),
    }));

    expect(other).toBeNull();
    expect(own?.id.value).toBe(USER_A);
  });

  it("asUser does not leak app.user_id to the next transaction on the pool", async () => {
    await seedUser(admin, USER_A, EMAIL_A);
    await seedUser(admin, USER_B, EMAIL_B);
    const idA = UserId.create(USER_A);
    const idB = UserId.create(USER_B);
    const transaction = transactionOn(singleConnectionApp);

    await transaction.asUser(idA, (repositories) => repositories.users.findById(idA));
    const seenByB = await transaction.asUser(idB, (repositories) =>
      repositories.users.findById(idA),
    );

    expect(seenByB).toBeNull();
  });

  it("the repositories work together in one transaction: signup-shaped work stores user, verify token and outbox row", async () => {
    const user = newUser(USER_A, EMAIL_A);

    await transactionOn(app).asUser(user.id, async (repositories) => {
      await repositories.users.add(user);
      await repositories.actionTokens.add(newVerifyToken(USER_A));
      await repositories.emailOutbox.enqueueVerificationEmail({
        toEmail: user.email,
        verifyUrl: "https://app.example.com/verify-email?token=abc",
      });
    });

    expect(await countRows(admin, "users")).toBe(1);
    expect(await countRows(admin, "user_action_tokens")).toBe(1);
    expect(await countRows(admin, "email_outbox")).toBe(1);
  });
});
