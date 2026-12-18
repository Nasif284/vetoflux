import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { SignupRequest } from "../../../../src/modules/identity/domain/entities/signup-request.entity.ts";
import { ActionToken } from "../../../../src/modules/identity/domain/entities/action-token.entity.ts";
import { User } from "../../../../src/modules/identity/domain/entities/user.entity.ts";
import { ActionTokenPurpose } from "../../../../src/modules/identity/domain/value-objects/action-token-purpose.value-object.ts";
import { DisplayName } from "../../../../src/modules/identity/domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../../../src/modules/identity/domain/value-objects/password-hash.value-object.ts";
import { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { PrismaIdentityTransaction } from "../../../../src/modules/identity/infrastructure/repositories/prisma/prisma-identity-transaction.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { PrismaTransactionScope } from "../../../../src/shared/infrastructure/prisma/transaction-scope.ts";
import { ErrorCodes } from "@vetoflux/errors";
import { newUuidV7 } from "../../../../src/shared/infrastructure/system/uuidv7.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";
const HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$aGFzaC1hLWhhc2gtYQ";
const NOW = new Date();
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const TOKEN_ID = "0190a1b2-0000-7000-8000-000000004001";
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");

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
    purpose: PASSWORD_RESET,
    tokenHash: TokenHash.create(new Uint8Array(32).fill(9)),
    requestedIp: null,
    now: NOW,
  });
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now())`;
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

  function transactionOn(
    prisma: PrismaClient,
    scope: PrismaTransactionScope = new PrismaTransactionScope(prisma),
  ): PrismaIdentityTransaction {
    return new PrismaIdentityTransaction(
      prisma,
      {
        emailPayloadKey: PAYLOAD_KEY,
        newId: newUuidV7,
      },
      scope,
    );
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

  describe("sign-up modes", () => {
    const SIGNUP_EMAIL = "carol@example.com";

    function hashOf(n: number): TokenHash {
      return TokenHash.create(new Uint8Array(32).fill(n));
    }

    function requestId(n: number): string {
      return `0190a1b2-0000-7000-8000-${(0x6000 + n).toString(16).padStart(12, "0")}`;
    }

    function seedRequest(n: number, email: string): Promise<number> {
      return admin.$executeRaw`
        INSERT INTO signup_requests (id, email, token_hash, expires_at, created_at)
        VALUES (${requestId(n)}::uuid, ${email}::citext, ${Buffer.from(hashOf(n).toBytes())},
                ${new Date(NOW.getTime() + 3_600_000)}::timestamptz, ${NOW}::timestamptz)`;
    }

    function issueRequest(n: number, email: string): SignupRequest {
      return SignupRequest.issue({
        id: requestId(n),
        email: EmailAddress.create(email),
        tokenHash: hashOf(n),
        requestedIp: null,
        now: NOW,
      });
    }

    async function countRequests(): Promise<number> {
      const rows = await admin.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS "count" FROM signup_requests`;
      return Number(rows[0]?.count);
    }

    async function usedCount(): Promise<number> {
      const rows = await admin.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS "count" FROM signup_requests WHERE used_at IS NOT NULL`;
      return Number(rows[0]?.count);
    }

    beforeEach(async () => {
      await admin.$executeRaw`TRUNCATE signup_requests`;
    });

    it("asSignup commits the request and the outbox row when the work resolves", async () => {
      await transactionOn(app).asSignup(async (repositories) => {
        await repositories.signupRequests.add(issueRequest(1, SIGNUP_EMAIL));
        await repositories.emailOutbox.enqueueSignupEmail({
          toEmail: EmailAddress.create(SIGNUP_EMAIL),
          signupUrl: "https://app.example.com/signup/complete#token=abc",
          linkExpiresAt: new Date("2026-12-08T11:00:00.000Z"),
        });
      });

      expect(await countRequests()).toBe(1);
      expect(await countRows(admin, "email_outbox")).toBe(1);
    });

    it("asSignup rolls back everything and rethrows when the work rejects", async () => {
      const failure = new Error("work failed");

      const error = await rejectionOf(
        transactionOn(app).asSignup(async (repositories) => {
          await repositories.signupRequests.add(issueRequest(1, SIGNUP_EMAIL));
          await repositories.emailOutbox.enqueueExistingAccountEmail({
            toEmail: EmailAddress.create(SIGNUP_EMAIL),
            loginUrl: "https://app.example.com/login",
            linkExpiresAt: new Date("2026-12-08T11:00:00.000Z"),
          });
          throw failure;
        }),
      );

      expect(error).toBe(failure);
      expect(await countRequests()).toBe(0);
      expect(await countRows(admin, "email_outbox")).toBe(0);
    });

    it("asSignup has no app.user_id and no token hash, so it reads no existing request", async () => {
      await seedRequest(1, SIGNUP_EMAIL);

      const found = await transactionOn(app).asSignup((repositories) =>
        repositories.signupRequests.findByHash(hashOf(1)),
      );

      expect(found).toBeNull();
    });

    it("asSignupToken commits the work when it resolves", async () => {
      await seedRequest(1, SIGNUP_EMAIL);

      await transactionOn(app).asSignupToken(hashOf(1), async (repositories) => {
        const request = await repositories.signupRequests.findByHashForUpdate(hashOf(1));
        if (request === null) {
          throw new Error("expected the request to be visible");
        }
        request.consume(NOW);
        await repositories.signupRequests.save(request);
      });

      expect(await usedCount()).toBe(1);
    });

    it("asSignupToken rolls back when the work rejects", async () => {
      await seedRequest(1, SIGNUP_EMAIL);
      const failure = new Error("work failed");

      const error = await rejectionOf(
        transactionOn(app).asSignupToken(hashOf(1), async (repositories) => {
          const request = await repositories.signupRequests.findByHash(hashOf(1));
          if (request === null) {
            throw new Error("expected the request to be visible");
          }
          request.consume(NOW);
          await repositories.signupRequests.save(request);
          throw failure;
        }),
      );

      expect(error).toBe(failure);
      expect(await usedCount()).toBe(0);
    });

    it("asSignupToken sees only the request with that hash", async () => {
      await seedRequest(1, SIGNUP_EMAIL);
      await seedRequest(2, "dave@example.com");

      const { own, other } = await transactionOn(app).asSignupToken(
        hashOf(1),
        async (repositories) => ({
          own: await repositories.signupRequests.findByHash(hashOf(1)),
          other: await repositories.signupRequests.findByHash(hashOf(2)),
        }),
      );

      expect(own?.id).toBe(requestId(1));
      expect(other).toBeNull();
    });

    it("asSignupToken does not leak app.signup_token_hash to the next transaction on the pool", async () => {
      await seedRequest(1, SIGNUP_EMAIL);
      const transaction = transactionOn(singleConnectionApp);

      const first = await transaction.asSignupToken(hashOf(1), (repositories) =>
        repositories.signupRequests.findByHash(hashOf(1)),
      );
      const second = await transaction.asSignup((repositories) =>
        repositories.signupRequests.findByHash(hashOf(1)),
      );
      const third = await transaction.asSignupToken(hashOf(2), (repositories) =>
        repositories.signupRequests.findByHash(hashOf(1)),
      );

      expect(first?.id).toBe(requestId(1));
      expect(second).toBeNull();
      expect(third).toBeNull();
    });

    it("asNewUser adds the user and marks the request used in one transaction", async () => {
      await seedRequest(1, SIGNUP_EMAIL);
      const user = newUser(USER_A, SIGNUP_EMAIL);

      await transactionOn(app).asNewUser(user.id, hashOf(1), async (repositories) => {
        const request = await repositories.signupRequests.findByHashForUpdate(hashOf(1));
        if (request === null) {
          throw new Error("expected the request to be visible");
        }
        request.consume(NOW);
        await repositories.users.add(user);
        await repositories.signupRequests.save(request);
      });

      expect(await countRows(admin, "users")).toBe(1);
      expect(await usedCount()).toBe(1);
    });

    it("asNewUser rolls back the user and the used mark when the work rejects afterwards", async () => {
      await seedRequest(1, SIGNUP_EMAIL);
      const user = newUser(USER_A, SIGNUP_EMAIL);
      const failure = new Error("work failed");

      const error = await rejectionOf(
        transactionOn(app).asNewUser(user.id, hashOf(1), async (repositories) => {
          const request = await repositories.signupRequests.findByHashForUpdate(hashOf(1));
          if (request === null) {
            throw new Error("expected the request to be visible");
          }
          request.consume(NOW);
          await repositories.users.add(user);
          await repositories.signupRequests.save(request);
          throw failure;
        }),
      );

      expect(error).toBe(failure);
      expect(await countRows(admin, "users")).toBe(0);
      expect(await usedCount()).toBe(0);
    });

    it("asNewUser sets both settings: only the new user and only that request are visible, and neither leaks", async () => {
      await seedRequest(1, SIGNUP_EMAIL);
      await seedRequest(2, "dave@example.com");
      await seedUser(admin, USER_B, EMAIL_B);
      const transaction = transactionOn(singleConnectionApp);

      const seen = await transaction.asNewUser(
        UserId.create(USER_A),
        hashOf(1),
        async (repositories) => ({
          request: await repositories.signupRequests.findByHash(hashOf(1)),
          otherRequest: await repositories.signupRequests.findByHash(hashOf(2)),
          otherUser: await repositories.users.findById(UserId.create(USER_B)),
        }),
      );
      const after = await transaction.asSignup((repositories) =>
        repositories.signupRequests.findByHash(hashOf(1)),
      );
      const afterUser = await transaction.asUser(UserId.create(USER_A), (repositories) =>
        repositories.users.findById(UserId.create(USER_B)),
      );

      expect(seen.request?.id).toBe(requestId(1));
      expect(seen.otherRequest).toBeNull();
      expect(seen.otherUser).toBeNull();
      expect(after).toBeNull();
      expect(afterUser).toBeNull();
    });
  });

  describe("invited sign-up mode", () => {
    it("asNewInvitedUser sets app.user_id and opens a scope that workspaces can join", async () => {
      const scope = new PrismaTransactionScope(app);
      const user = newUser(USER_A, EMAIL_A);

      const seen = await transactionOn(app, scope).asNewInvitedUser(
        user.id,
        async (repositories) => {
          await repositories.users.add(user);
          const joined = await scope.join(async (tx) => {
            const settings = await tx.$queryRaw<{ user_id: string; txid: bigint }[]>`
            SELECT current_setting('app.user_id') AS user_id, txid_current() AS txid`;
            const rows = await tx.$queryRaw<{ id: string }[]>`
            SELECT id::text AS id FROM users WHERE id = ${USER_A}::uuid`;
            return { settings: settings[0], rows };
          });
          const outer = await scope.join(
            (tx) => tx.$queryRaw<{ txid: bigint }[]>`SELECT txid_current() AS txid`,
          );
          // Stands in for workspaces, which confirms the scope once the invite is redeemed.
          scope.confirm();
          return { joined, outerTxid: outer[0]?.txid };
        },
      );

      expect(seen.joined.settings?.user_id).toBe(USER_A);
      expect(seen.joined.rows).toEqual([{ id: USER_A }]);
      expect(seen.joined.settings?.txid).toBe(seen.outerTxid);
      expect(await countRows(admin, "users")).toBe(1);
    });

    it("asNewInvitedUser leaves no user row when the work rejects after a join", async () => {
      const scope = new PrismaTransactionScope(app);
      const user = newUser(USER_A, EMAIL_A);
      const failure = new Error("work failed");

      const error = await rejectionOf(
        transactionOn(app, scope).asNewInvitedUser(user.id, async (repositories) => {
          await repositories.users.add(user);
          await scope.join((tx) => tx.$queryRaw`SELECT 1`);
          throw failure;
        }),
      );

      expect(error).toBe(failure);
      expect(await countRows(admin, "users")).toBe(0);
    });

    it("asNewInvitedUser commits no account unless the joined work confirmed the scope", async () => {
      const scope = new PrismaTransactionScope(app);
      const user = newUser(USER_A, EMAIL_A);

      const error = await rejectionOf(
        transactionOn(app, scope).asNewInvitedUser(user.id, async (repositories) => {
          await repositories.users.add(user);
          await scope.join((tx) => tx.$queryRaw`SELECT 1`);
          return "joined without redeeming";
        }),
      );

      expect(error).toMatchObject({ code: ErrorCodes.INTERNAL });
      expect(await countRows(admin, "users")).toBe(0);
    });

    it("asNewInvitedUser refuses a second scope opened inside the first", async () => {
      const scope = new PrismaTransactionScope(app);
      const transaction = transactionOn(app, scope);

      const error = await rejectionOf(
        transaction.asNewInvitedUser(UserId.create(USER_A), () =>
          transaction.asNewInvitedUser(UserId.create(USER_B), () => Promise.resolve()),
        ),
      );

      expect(error).toMatchObject({ code: ErrorCodes.INTERNAL });
    });
  });
});
