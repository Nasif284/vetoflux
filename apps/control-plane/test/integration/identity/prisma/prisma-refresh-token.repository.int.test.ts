import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { RefreshToken } from "../../../../src/modules/identity/domain/entities/refresh-token.entity.ts";
import { RefreshTokenRotation } from "../../../../src/modules/identity/domain/services/refresh-token-rotation.ts";
import { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { PrismaRefreshTokenRepository } from "../../../../src/modules/identity/infrastructure/repositories/prisma-refresh-token.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  withUser,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const FAMILY_1 = "0190a1b2-0000-7000-8000-0000000f0001";
const FAMILY_2 = "0190a1b2-0000-7000-8000-0000000f0002";
const NOW = new Date("2026-12-08T10:00:00.000Z");
const EARLIER = new Date("2026-12-07T09:00:00.123Z");
const FAMILY_EXPIRES_AT = new Date("2027-01-07T10:00:00.000Z");

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function tokenId(n: number): string {
  return `0190a1b2-0000-7000-8000-${(0x1000 + n).toString(16).padStart(12, "0")}`;
}

function hashOf(n: number): TokenHash {
  return TokenHash.create(new Uint8Array(32).fill(n));
}

interface ITokenOverrides {
  userId?: string;
  familyId?: string;
  ip?: string | null;
  userAgent?: string | null;
  replacedById?: string | null;
  revokedAt?: Date | null;
}

function buildToken(n: number, overrides: ITokenOverrides = {}): RefreshToken {
  return RefreshToken.restore({
    id: tokenId(n),
    userId: UserId.create(overrides.userId ?? USER_A),
    tokenHash: hashOf(n),
    familyId: overrides.familyId ?? FAMILY_1,
    familyExpiresAt: FAMILY_EXPIRES_AT,
    expiresAt: new Date("2026-12-22T10:00:00.456Z"),
    replacedById: overrides.replacedById ?? null,
    revokedAt: overrides.revokedAt ?? null,
    ip: overrides.ip === undefined ? "203.0.113.7" : overrides.ip,
    userAgent: overrides.userAgent === undefined ? "Mozilla/5.0 (Test)" : overrides.userAgent,
    createdAt: new Date("2026-12-01T08:09:10.789Z"),
  });
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now())`;
}

function seedToken(admin: PrismaClient, token: RefreshToken): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO refresh_tokens
      (id, user_id, token_hash, family_id, replaced_by_id, expires_at, family_expires_at,
       revoked_at, ip, user_agent, created_at)
    VALUES
      (${token.id}::uuid, ${token.userId.value}::uuid, ${Buffer.from(token.tokenHash.toBytes())},
       ${token.familyId}::uuid, ${token.replacedById}::uuid, ${token.expiresAt}::timestamptz,
       ${token.familyExpiresAt}::timestamptz, ${token.revokedAt}::timestamptz,
       ${token.ip}::inet, ${token.userAgent}, ${token.createdAt}::timestamptz)`;
}

interface IStoredToken {
  id: string;
  familyId: string;
  replacedById: string | null;
  revokedAt: Date | null;
}

async function readAllStored(admin: PrismaClient): Promise<IStoredToken[]> {
  return admin.$queryRaw<IStoredToken[]>`
    SELECT id::text AS "id", family_id::text AS "familyId",
           replaced_by_id::text AS "replacedById", revoked_at AS "revokedAt"
    FROM refresh_tokens ORDER BY id`;
}

async function readStored(admin: PrismaClient, id: string): Promise<IStoredToken> {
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

function requireToken(token: RefreshToken | null): RefreshToken {
  if (token === null) {
    throw new Error("expected the token to exist");
  }
  return token;
}

function expectSameToken(actual: RefreshToken, expected: RefreshToken): void {
  expect(actual.id).toBe(expected.id);
  expect(actual.userId.value).toBe(expected.userId.value);
  expect(Array.from(actual.tokenHash.toBytes())).toEqual(Array.from(expected.tokenHash.toBytes()));
  expect(actual.familyId).toBe(expected.familyId);
  expect(actual.familyExpiresAt.getTime()).toBe(expected.familyExpiresAt.getTime());
  expect(actual.expiresAt.getTime()).toBe(expected.expiresAt.getTime());
  expect(actual.replacedById).toBe(expected.replacedById);
  expect(actual.revokedAt?.getTime() ?? null).toBe(expected.revokedAt?.getTime() ?? null);
  expect(actual.ip).toBe(expected.ip);
  expect(actual.userAgent).toBe(expected.userAgent);
  expect(actual.createdAt.getTime()).toBe(expected.createdAt.getTime());
}

type Outcome = "rotate" | "reused";

async function rotateLikeRefreshSession(
  tx: TransactionClient,
  hash: TokenHash,
  newId: string,
  newHash: TokenHash,
  afterLock: () => Promise<void>,
): Promise<Outcome> {
  const repository = new PrismaRefreshTokenRepository(tx);
  const current = await repository.findByHashForUpdate(hash);
  if (current === null) {
    throw new Error("expected the token to exist");
  }
  await afterLock();
  if (RefreshTokenRotation.decide(current, NOW) !== "rotate") {
    await repository.revokeFamily(current.familyId, NOW);
    return "reused";
  }
  const next = RefreshToken.issue({
    id: newId,
    userId: current.userId,
    tokenHash: newHash,
    familyId: current.familyId,
    familyExpiresAt: current.familyExpiresAt,
    ip: null,
    userAgent: null,
    now: NOW,
  });
  await repository.add(next);
  current.markReplacedBy(next.id);
  await repository.save(current);
  return "rotate";
}

describe("PrismaRefreshTokenRepository", () => {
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

  function findAs(userId: string, hash: TokenHash): Promise<RefreshToken | null> {
    return withUser(app, userId, (tx) =>
      new PrismaRefreshTokenRepository(tx).findByHashForUpdate(hash),
    );
  }

  function addAs(userId: string, token: RefreshToken): Promise<void> {
    return withUser(app, userId, (tx) => new PrismaRefreshTokenRepository(tx).add(token));
  }

  function saveAs(userId: string, token: RefreshToken): Promise<void> {
    return withUser(app, userId, (tx) => new PrismaRefreshTokenRepository(tx).save(token));
  }

  it("findByHashForUpdate returns null for an unknown hash", async () => {
    expect(await findAs(USER_A, hashOf(99))).toBeNull();
  });

  it("findByHashForUpdate returns null for another user's token (RLS)", async () => {
    await seedToken(admin, buildToken(1, { userId: USER_B }));

    expect(await findAs(USER_A, hashOf(1))).toBeNull();
  });

  it("add then findByHashForUpdate returns an equal token", async () => {
    const ipv4 = buildToken(1, { ip: "203.0.113.7" });
    const ipv6 = buildToken(2, { ip: "2001:db8::1" });

    await addAs(USER_A, ipv4);
    await addAs(USER_A, ipv6);

    expectSameToken(requireToken(await findAs(USER_A, hashOf(1))), ipv4);
    expectSameToken(requireToken(await findAs(USER_A, hashOf(2))), ipv6);
  });

  it("add with null ip and user agent round-trips the nulls", async () => {
    const token = buildToken(1, { ip: null, userAgent: null });

    await addAs(USER_A, token);

    const loaded = requireToken(await findAs(USER_A, hashOf(1)));
    expect(loaded.ip).toBeNull();
    expect(loaded.userAgent).toBeNull();
    expectSameToken(loaded, token);
  });

  it("add refuses a duplicate token hash", async () => {
    const first = buildToken(1);
    await seedToken(admin, first);
    const duplicate = RefreshToken.restore({
      id: tokenId(2),
      userId: UserId.create(USER_A),
      tokenHash: hashOf(1),
      familyId: FAMILY_2,
      familyExpiresAt: FAMILY_EXPIRES_AT,
      expiresAt: new Date("2026-12-22T10:00:00.000Z"),
      replacedById: null,
      revokedAt: null,
      ip: null,
      userAgent: null,
      createdAt: NOW,
    });

    await rejectionOf(addAs(USER_A, duplicate));

    const stored = await readAllStored(admin);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(first.id);
    expect(stored[0]?.familyId).toBe(FAMILY_1);
  });

  it("add of a token for another user fails under RLS", async () => {
    await rejectionOf(addAs(USER_A, buildToken(1, { userId: USER_B })));

    expect(await readAllStored(admin)).toEqual([]);
  });

  it("save writes replacedById and revokedAt", async () => {
    const current = buildToken(1);
    const next = buildToken(2);
    const revoked = buildToken(3);
    await seedToken(admin, current);
    await seedToken(admin, next);
    await seedToken(admin, revoked);

    current.markReplacedBy(next.id);
    await saveAs(USER_A, current);
    revoked.revoke(NOW);
    await saveAs(USER_A, revoked);

    const reloadedCurrent = requireToken(await findAs(USER_A, hashOf(1)));
    expect(reloadedCurrent.replacedById).toBe(next.id);
    expect(reloadedCurrent.revokedAt).toBeNull();
    const reloadedRevoked = requireToken(await findAs(USER_A, hashOf(3)));
    expect(reloadedRevoked.revokedAt?.getTime()).toBe(NOW.getTime());
    expect(reloadedRevoked.replacedById).toBeNull();
  });

  it("save of an unknown or hidden token fails", async () => {
    const hidden = buildToken(1, { userId: USER_B });
    await seedToken(admin, hidden);
    const neverAdded = buildToken(2);
    hidden.revoke(NOW);
    neverAdded.revoke(NOW);

    await rejectionOf(saveAs(USER_A, neverAdded));
    await rejectionOf(saveAs(USER_A, hidden));

    const stored = await readAllStored(admin);
    expect(stored).toHaveLength(1);
    expect((await readStored(admin, hidden.id)).revokedAt).toBeNull();
  });

  it("revokeFamily revokes every unrevoked token of the family, keeps the first revoke time of already revoked ones, and leaves other families alone", async () => {
    await seedToken(admin, buildToken(2));
    await seedToken(admin, buildToken(1, { replacedById: tokenId(2), revokedAt: EARLIER }));
    await seedToken(admin, buildToken(3));
    await seedToken(admin, buildToken(4, { familyId: FAMILY_2 }));

    await withUser(app, USER_A, (tx) =>
      new PrismaRefreshTokenRepository(tx).revokeFamily(FAMILY_1, NOW),
    );

    expect((await readStored(admin, tokenId(1))).revokedAt?.getTime()).toBe(EARLIER.getTime());
    expect((await readStored(admin, tokenId(2))).revokedAt?.getTime()).toBe(NOW.getTime());
    expect((await readStored(admin, tokenId(3))).revokedAt?.getTime()).toBe(NOW.getTime());
    expect((await readStored(admin, tokenId(4))).revokedAt).toBeNull();
  });

  it("revokeAllForUser revokes every unrevoked row of the user and none of another user's", async () => {
    await seedToken(admin, buildToken(2));
    await seedToken(admin, buildToken(1, { replacedById: tokenId(2), revokedAt: EARLIER }));
    await seedToken(admin, buildToken(3, { familyId: FAMILY_2 }));
    await seedToken(admin, buildToken(4, { userId: USER_B }));
    await seedToken(admin, buildToken(5, { userId: USER_B, familyId: FAMILY_2 }));

    await withUser(app, USER_A, (tx) =>
      new PrismaRefreshTokenRepository(tx).revokeAllForUser(UserId.create(USER_A), NOW),
    );

    expect((await readStored(admin, tokenId(1))).revokedAt?.getTime()).toBe(EARLIER.getTime());
    expect((await readStored(admin, tokenId(2))).revokedAt?.getTime()).toBe(NOW.getTime());
    expect((await readStored(admin, tokenId(3))).revokedAt?.getTime()).toBe(NOW.getTime());
    expect((await readStored(admin, tokenId(4))).revokedAt).toBeNull();
    expect((await readStored(admin, tokenId(5))).revokedAt).toBeNull();
  });

  it("revokeAllForUser in user A's context cannot revoke user B's rows (RLS)", async () => {
    await seedToken(admin, buildToken(4, { userId: USER_B }));

    await withUser(app, USER_A, (tx) =>
      new PrismaRefreshTokenRepository(tx).revokeAllForUser(UserId.create(USER_B), NOW),
    );

    expect((await readStored(admin, tokenId(4))).revokedAt).toBeNull();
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
      await new PrismaRefreshTokenRepository(tx).findByHashForUpdate(hashOf(1));
      markLocked();
      await released;
      events.push("first-transaction-ends");
    });

    try {
      await locked;
      const second = withUser(app, USER_A, async (tx) => {
        const token = await new PrismaRefreshTokenRepository(tx).findByHashForUpdate(hashOf(1));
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

  it("two concurrent rotations of one token give one rotate and one reuse", async () => {
    await seedToken(admin, buildToken(1));
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });

    const first = withUser(app, USER_A, (tx) =>
      rotateLikeRefreshSession(tx, hashOf(1), tokenId(2), hashOf(2), async () => {
        markLocked();
        await released;
      }),
    );

    try {
      await locked;
      const second = withUser(app, USER_A, (tx) =>
        rotateLikeRefreshSession(tx, hashOf(1), tokenId(3), hashOf(3), () => Promise.resolve()),
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
      release();

      const outcomes = await Promise.all([first, second]);

      expect([...outcomes].sort()).toEqual(["reused", "rotate"]);
    } finally {
      release();
      await first;
    }

    const stored = await readAllStored(admin);
    expect(stored).toHaveLength(2);
    expect(stored.every((token) => token.familyId === FAMILY_1)).toBe(true);
    expect(stored.every((token) => token.revokedAt !== null)).toBe(true);
  });
});
