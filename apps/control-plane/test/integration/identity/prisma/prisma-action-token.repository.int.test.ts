import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { ActionToken } from "../../../../src/modules/identity/domain/entities/action-token.entity.ts";
import { ActionTokenPurpose } from "../../../../src/modules/identity/domain/value-objects/action-token-purpose.value-object.ts";
import { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import { PrismaActionTokenRepository } from "../../../../src/modules/identity/infrastructure/prisma/repositories/prisma-action-token.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const NOW = new Date("2026-12-08T10:00:00.000Z");
const EARLIER = new Date("2026-12-07T09:00:00.123Z");
const EMAIL_VERIFY = ActionTokenPurpose.create("email_verify");
const PASSWORD_RESET = ActionTokenPurpose.create("password_reset");

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function tokenId(n: number): string {
  return `0190a1b2-0000-7000-8000-${(0x2000 + n).toString(16).padStart(12, "0")}`;
}

function hashOf(n: number): TokenHash {
  return TokenHash.create(new Uint8Array(32).fill(n));
}

interface TokenOverrides {
  userId?: string;
  purpose?: ActionTokenPurpose;
  expiresAt?: Date;
  usedAt?: Date | null;
  requestedIp?: string | null;
  createdAt?: Date;
}

// Token number `n` gets its own id and hash, so tests only say what differs.
function buildToken(n: number, overrides: TokenOverrides = {}): ActionToken {
  return ActionToken.restore({
    id: tokenId(n),
    userId: UserId.create(overrides.userId ?? USER_A),
    purpose: overrides.purpose ?? EMAIL_VERIFY,
    tokenHash: hashOf(n),
    expiresAt: overrides.expiresAt ?? new Date("2026-12-09T10:00:00.456Z"),
    usedAt: overrides.usedAt === undefined ? null : overrides.usedAt,
    requestedIp: overrides.requestedIp === undefined ? "203.0.113.7" : overrides.requestedIp,
    createdAt: overrides.createdAt ?? new Date("2026-12-08T08:09:10.789Z"),
  });
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now())`;
}

// Inserts the row directly as the superuser, so these tests do not depend on `add`.
function seedToken(admin: PrismaClient, token: ActionToken): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO user_action_tokens
      (id, user_id, purpose, token_hash, expires_at, used_at, requested_ip, created_at)
    VALUES
      (${token.id}::uuid, ${token.userId.value}::uuid, ${token.purpose.value},
       ${Buffer.from(token.tokenHash.toBytes())}, ${token.expiresAt}::timestamptz,
       ${token.usedAt}::timestamptz, ${token.requestedIp}::inet, ${token.createdAt}::timestamptz)`;
}

interface StoredToken {
  id: string;
  userId: string;
  usedAt: Date | null;
}

async function readAllStored(admin: PrismaClient): Promise<StoredToken[]> {
  return admin.$queryRaw<StoredToken[]>`
    SELECT id::text AS "id", user_id::text AS "userId", used_at AS "usedAt"
    FROM user_action_tokens ORDER BY id`;
}

async function readStored(admin: PrismaClient, id: string): Promise<StoredToken> {
  const row = (await readAllStored(admin)).find((stored) => stored.id === id);
  if (row === undefined) {
    throw new Error(`test setup: no token ${id}`);
  }
  return row;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function requireToken(token: ActionToken | null): ActionToken {
  if (token === null) {
    throw new Error("expected the token to exist");
  }
  return token;
}

function expectSameToken(actual: ActionToken, expected: ActionToken): void {
  expect(actual.id).toBe(expected.id);
  expect(actual.userId.value).toBe(expected.userId.value);
  expect(actual.purpose.value).toBe(expected.purpose.value);
  expect(Array.from(actual.tokenHash.toBytes())).toEqual(Array.from(expected.tokenHash.toBytes()));
  expect(actual.expiresAt.getTime()).toBe(expected.expiresAt.getTime());
  expect(actual.usedAt?.getTime() ?? null).toBe(expected.usedAt?.getTime() ?? null);
  expect(actual.requestedIp).toBe(expected.requestedIp);
  expect(actual.createdAt.getTime()).toBe(expected.createdAt.getTime());
}

describe("PrismaActionTokenRepository", () => {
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
    await seedUser(admin, USER_A, "alice@example.com");
    await seedUser(admin, USER_B, "bob@example.com");
  });

  function findAs(userId: string, hash: TokenHash): Promise<ActionToken | null> {
    return withUser(app, userId, (tx) =>
      new PrismaActionTokenRepository(tx).findByHashForUpdate(hash),
    );
  }

  function addAs(userId: string, token: ActionToken): Promise<void> {
    return withUser(app, userId, (tx) => new PrismaActionTokenRepository(tx).add(token));
  }

  function saveAs(userId: string, token: ActionToken): Promise<void> {
    return withUser(app, userId, (tx) => new PrismaActionTokenRepository(tx).save(token));
  }

  it("findByHashForUpdate returns null for an unknown hash", async () => {
    expect(await findAs(USER_A, hashOf(99))).toBeNull();
  });

  it("findByHashForUpdate returns null for another user's token (RLS)", async () => {
    await seedToken(admin, buildToken(1, { userId: USER_B }));

    expect(await findAs(USER_A, hashOf(1))).toBeNull();
  });

  it("findByHashForUpdate finds a used or expired token", async () => {
    const used = buildToken(1, { usedAt: EARLIER });
    const expired = buildToken(2, { expiresAt: EARLIER });
    await seedToken(admin, used);
    await seedToken(admin, expired);

    expectSameToken(requireToken(await findAs(USER_A, hashOf(1))), used);
    expectSameToken(requireToken(await findAs(USER_A, hashOf(2))), expired);
  });

  it("add then findByHashForUpdate returns an equal token", async () => {
    const withIp = buildToken(1, { requestedIp: "203.0.113.7" });
    const withoutIp = buildToken(2, { requestedIp: null, purpose: PASSWORD_RESET });

    await addAs(USER_A, withIp);
    await addAs(USER_A, withoutIp);

    expectSameToken(requireToken(await findAs(USER_A, hashOf(1))), withIp);
    expectSameToken(requireToken(await findAs(USER_A, hashOf(2))), withoutIp);
  });

  it("add refuses a duplicate token hash", async () => {
    const first = buildToken(1);
    await seedToken(admin, first);
    const duplicate = ActionToken.restore({
      id: tokenId(2),
      userId: UserId.create(USER_A),
      purpose: EMAIL_VERIFY,
      tokenHash: hashOf(1),
      expiresAt: new Date("2026-12-09T10:00:00.000Z"),
      usedAt: null,
      requestedIp: null,
      createdAt: NOW,
    });

    await rejectionOf(addAs(USER_A, duplicate));

    const stored = await readAllStored(admin);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(first.id);
  });

  it("add of a token for another user fails under RLS", async () => {
    await rejectionOf(addAs(USER_A, buildToken(1, { userId: USER_B })));

    expect(await readAllStored(admin)).toEqual([]);
  });

  it("save writes used_at", async () => {
    const token = buildToken(1);
    await seedToken(admin, token);

    token.consume(EMAIL_VERIFY, NOW);
    await saveAs(USER_A, token);

    const reloaded = requireToken(await findAs(USER_A, hashOf(1)));
    expect(reloaded.usedAt?.getTime()).toBe(NOW.getTime());
  });

  it("save of an unknown or hidden token fails", async () => {
    const hidden = buildToken(1, { userId: USER_B });
    await seedToken(admin, hidden);
    const neverAdded = buildToken(2);
    hidden.consume(EMAIL_VERIFY, NOW);
    neverAdded.consume(EMAIL_VERIFY, NOW);

    await rejectionOf(saveAs(USER_A, neverAdded));
    await rejectionOf(saveAs(USER_A, hidden));

    expect(await readAllStored(admin)).toHaveLength(1);
    expect((await readStored(admin, hidden.id)).usedAt).toBeNull();
  });

  it("markOpenTokensUsed marks every unused token of that user and purpose, expired or not, keeps used_at of used ones, and leaves the other purpose and other users alone", async () => {
    await seedToken(admin, buildToken(1));
    await seedToken(admin, buildToken(2, { expiresAt: EARLIER }));
    await seedToken(admin, buildToken(3, { usedAt: EARLIER }));
    await seedToken(admin, buildToken(4, { purpose: PASSWORD_RESET }));
    await seedToken(admin, buildToken(5, { userId: USER_B }));

    await withUser(app, USER_A, (tx) =>
      new PrismaActionTokenRepository(tx).markOpenTokensUsed(
        UserId.create(USER_A),
        EMAIL_VERIFY,
        NOW,
      ),
    );

    expect((await readStored(admin, tokenId(1))).usedAt?.getTime()).toBe(NOW.getTime());
    expect((await readStored(admin, tokenId(2))).usedAt?.getTime()).toBe(NOW.getTime());
    expect((await readStored(admin, tokenId(3))).usedAt?.getTime()).toBe(EARLIER.getTime());
    expect((await readStored(admin, tokenId(4))).usedAt).toBeNull();
    expect((await readStored(admin, tokenId(5))).usedAt).toBeNull();
  });

  it("countCreatedSince counts only this user's tokens of this purpose", async () => {
    const justBefore = new Date(NOW.getTime() - 1);
    await seedToken(admin, buildToken(1, { createdAt: NOW }));
    await seedToken(admin, buildToken(2, { createdAt: justBefore }));
    await seedToken(admin, buildToken(3, { createdAt: new Date(NOW.getTime() + 60_000) }));
    await seedToken(admin, buildToken(4, { createdAt: NOW, usedAt: NOW }));
    await seedToken(admin, buildToken(5, { createdAt: NOW, purpose: PASSWORD_RESET }));
    await seedToken(admin, buildToken(6, { createdAt: NOW, userId: USER_B }));

    const count = await withUser(app, USER_A, (tx) =>
      new PrismaActionTokenRepository(tx).countCreatedSince(
        UserId.create(USER_A),
        EMAIL_VERIFY,
        NOW,
      ),
    );

    expect(count).toBe(3);
  });

  it("findByHashForUpdate locks the row until the transaction ends", async () => {
    await seedToken(admin, buildToken(1));
    const events: string[] = [];
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });

    const first = withUser(app, USER_A, async (tx) => {
      await new PrismaActionTokenRepository(tx).findByHashForUpdate(hashOf(1));
      markLocked();
      await released;
      events.push("first-transaction-ends");
    });

    try {
      await locked;
      const second = withUser(app, USER_A, async (tx) => {
        const token = await new PrismaActionTokenRepository(tx).findByHashForUpdate(hashOf(1));
        events.push("second-read-returns");
        return token;
      });

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(events).toEqual([]);

      release();
      const secondToken = await second;
      await first;

      expect(events).toEqual(["first-transaction-ends", "second-read-returns"]);
      expect(secondToken?.id).toBe(tokenId(1));
    } finally {
      release();
      await first;
    }
  });
});
