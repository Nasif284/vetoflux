// Integration tests for spec s4-sign-in step 19: the Prisma unit of work and identity stores,
// run against a real Postgres with the real migrations, as the s4_app login (RLS applies).
//
// Each test seeds its own rows with fresh IDs and emails, so tests do not depend on order.
// Rows that must exist "from outside" (the other user's data) are seeded as the superuser.
import { randomBytes, randomUUID } from "node:crypto";
import { DecryptionError, localKeyProvider, openWithAad } from "@vetoflux/crypto";
import { DomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "../../src/infrastructure/prisma/create-prisma-client.ts";
import type { IdGenerator } from "../../src/modules/identity/application/ports/id-generator.ts";
import type { IdentityStores } from "../../src/modules/identity/application/ports/identity-unit-of-work.ts";
import { ActionToken } from "../../src/modules/identity/domain/action-token.ts";
import { DisplayName } from "../../src/modules/identity/domain/display-name.ts";
import { Email } from "../../src/modules/identity/domain/email.ts";
import { User } from "../../src/modules/identity/domain/user.ts";
import { PrismaIdentityUnitOfWork } from "../../src/modules/identity/infrastructure/prisma/prisma-identity-unit-of-work.ts";
import { outboxAssociatedData } from "../../src/modules/identity/infrastructure/prisma/prisma-email-outbox.ts";
import { startMigratedPostgres, type MigratedPostgres } from "../support/migrated-postgres.ts";

const NOW = new Date("2026-12-04T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
/// A fixed 32-byte test key. Never used outside tests.
const KEY = new Uint8Array(32).fill(7);

let db: MigratedPostgres;
let prisma: ReturnType<typeof createPrismaClient>;
let uow: PrismaIdentityUnitOfWork;

const ids: IdGenerator = { next: () => randomUUID() };

beforeAll(async () => {
  db = await startMigratedPostgres();
  prisma = createPrismaClient(db.appDatabaseUrl);
  uow = new PrismaIdentityUnitOfWork({ prisma, ids, emailPayloadKeys: localKeyProvider(KEY) });
});

afterAll(async () => {
  await prisma.$disconnect();
  await db.stop();
});

// ---------- helpers ----------

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function byteaSql(bytes: Uint8Array): string {
  return `'\\x${toHex(bytes)}'::bytea`;
}

function newHash(): Uint8Array {
  return new Uint8Array(randomBytes(32));
}

function newEmail(): Email {
  return Email.create(`${randomUUID()}@example.com`);
}

function newUser(email: Email = newEmail()): User {
  return User.register({
    id: randomUUID(),
    email,
    displayName: DisplayName.create("Test User"),
    passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA",
    securityStamp: randomUUID(),
    now: NOW,
  });
}

/** Inserts a user as the superuser (bypasses RLS) and gives back its id and email. */
async function seedUser(): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `${randomUUID()}@example.com`;
  await db.pg.query(
    `INSERT INTO users (id, email, display_name, password_hash, security_stamp, created_at, updated_at) ` +
      `VALUES ('${id}', '${email}', 'Seeded', 'hash', 'stamp', now(), now())`,
  );
  return { id, email };
}

async function seedRefreshToken(
  userId: string,
  familyId: string,
  hash: Uint8Array,
): Promise<string> {
  const id = randomUUID();
  await db.pg.query(
    `INSERT INTO refresh_tokens (id, user_id, token_hash, family_id, expires_at, created_at) ` +
      `VALUES ('${id}', '${userId}', ${byteaSql(hash)}, '${familyId}', now() + interval '14 days', now())`,
  );
  return id;
}

async function seedActionToken(
  userId: string,
  hash: Uint8Array,
  purpose = "email_verify",
): Promise<string> {
  const id = randomUUID();
  await db.pg.query(
    `INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, created_at) ` +
      `VALUES ('${id}', '${userId}', '${purpose}', ${byteaSql(hash)}, now() + interval '1 day', now())`,
  );
  return id;
}

function newRefreshToken(userId: string, familyId: string, hash: Uint8Array) {
  return {
    id: randomUUID(),
    userId,
    familyId,
    tokenHash: hash,
    expiresAt: new Date(NOW.getTime() + 14 * 24 * HOUR_MS),
    createdAt: NOW,
    ip: null,
    userAgent: null,
  };
}

function newActionToken(userId: string, hash: Uint8Array, now: Date = NOW): ActionToken {
  return ActionToken.issue({
    id: randomUUID(),
    userId,
    purpose: "email_verify",
    tokenHash: hash,
    now,
  });
}

async function count(sql: string): Promise<number> {
  return Number(await db.pg.query(sql));
}

async function userRowCount(id: string): Promise<number> {
  return count(`SELECT count(*) FROM users WHERE id = '${id}'`);
}

async function epochMs(column: string, table: string, id: string): Promise<string> {
  return db.pg.query(
    `SELECT (extract(epoch FROM ${column}) * 1000)::bigint FROM ${table} WHERE id = '${id}'`,
  );
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

async function expectDomainCode(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await errorOf(promise);
  expect(error).toBeInstanceOf(DomainError);
  expect(error).toMatchObject({ code });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------- RLS and the user context ----------

describe("row-level security through the adapter", () => {
  it("the adapter logs in as s4_app, which cannot bypass RLS", async () => {
    expect(new URL(db.appDatabaseUrl).username).toBe("s4_app");
    expect(await db.pg.query(`SELECT rolbypassrls FROM pg_roles WHERE rolname = 's4_app'`)).toBe(
      "f",
    );
  });

  it("finds no user when no user context is set", async () => {
    const existing = await seedUser();
    const found = await uow.run(null, (s) => s.users.findById(existing.id));
    expect(found).toBeNull();
  });

  it("does not let user A load user B by id", async () => {
    const a = await seedUser();
    const b = await seedUser();
    const seenOwn = await uow.run(a.id, (s) => s.users.findById(a.id));
    const seenOther = await uow.run(a.id, (s) => s.users.findById(b.id));
    expect(seenOwn?.id).toBe(a.id); // the context works, so the null below means something
    expect(seenOther).toBeNull();
  });

  it("does not let user A revoke user B's refresh tokens", async () => {
    const a = await seedUser();
    const b = await seedUser();
    const family = randomUUID();
    const tokenId = await seedRefreshToken(b.id, family, newHash());

    await uow.run(a.id, (s) => s.refreshTokens.revokeFamily(family, NOW));

    expect(
      await db.pg.query(`SELECT revoked_at IS NULL FROM refresh_tokens WHERE id = '${tokenId}'`),
    ).toBe("t");
  });

  it("does not count user B's action tokens for user A", async () => {
    const a = await seedUser();
    const b = await seedUser();
    await seedActionToken(b.id, newHash());

    const counted = await uow.run(a.id, (s) =>
      s.actionTokens.countSince(
        b.id,
        "email_verify",
        new Date(NOW.getTime() - 10 * 365 * 24 * HOUR_MS),
      ),
    );
    expect(counted).toBe(0);
  });

  it("does not let user A invalidate user B's open action tokens", async () => {
    const a = await seedUser();
    const b = await seedUser();
    const tokenId = await seedActionToken(b.id, newHash());

    await uow.run(a.id, (s) => s.actionTokens.invalidateOpen(b.id, "email_verify", NOW));

    expect(
      await db.pg.query(`SELECT used_at IS NULL FROM user_action_tokens WHERE id = '${tokenId}'`),
    ).toBe("t");
  });

  it("refuses to look up another user by email once user A is set, and keeps nothing", async () => {
    const a = await seedUser();
    const b = await seedUser();
    const tokenHash = newHash();

    const error = await errorOf(
      uow.run(a.id, async (s) => {
        await s.actionTokens.insert(newActionToken(a.id, tokenHash));
        await s.users.findForLogin(Email.create(b.email));
      }),
    );

    expect(error).not.toBeNull();
    // Fail closed: the whole unit of work rolled back, including the earlier insert.
    expect(
      await count(
        `SELECT count(*) FROM user_action_tokens WHERE token_hash = ${byteaSql(tokenHash)}`,
      ),
    ).toBe(0);
  });

  it("refuses to look up a second, different user in the same unit of work", async () => {
    const a = await seedUser();
    const b = await seedUser();

    const error = await errorOf(
      uow.run(null, async (s) => {
        await s.users.findForLogin(Email.create(a.email));
        await s.users.findForLogin(Email.create(b.email));
      }),
    );

    expect(error).not.toBeNull();
  });

  it("refuses to look up a refresh token of another user once a user is set", async () => {
    const a = await seedUser();
    const b = await seedUser();
    const hash = newHash();
    await seedRefreshToken(b.id, randomUUID(), hash);

    const error = await errorOf(uow.run(a.id, (s) => s.refreshTokens.findByHashForUpdate(hash)));

    expect(error).not.toBeNull();
  });

  it("refuses to insert a user with another id once user A is set, and keeps nothing", async () => {
    const a = await seedUser();
    const other = newUser();

    const error = await errorOf(uow.run(a.id, (s) => s.users.insert(other)));

    expect(error).not.toBeNull();
    expect(await userRowCount(other.id)).toBe(0);
  });

  it("sets the user context after a lookup, so later calls run under RLS for that user", async () => {
    const a = await seedUser();
    const hash = newHash();
    const family = randomUUID();
    await seedRefreshToken(a.id, family, hash);

    const ownRowAfterLookup = await uow.run(null, async (s) => {
      await s.refreshTokens.findByHashForUpdate(hash);
      return s.users.findById(a.id);
    });

    expect(ownRowAfterLookup?.id).toBe(a.id);
  });
});

// ---------- users ----------

describe("user store", () => {
  it("sign-up in one unit of work keeps the user, the token and the email together", async () => {
    const user = newUser();
    const tokenHash = newHash();

    await uow.run(null, async (s) => {
      await s.users.insert(user);
      await s.actionTokens.insert(newActionToken(user.id, tokenHash));
      await s.outbox.enqueue({
        template: "email_verify",
        toEmail: user.email,
        payload: { verificationUrl: "https://example.test/verify?token=abc" },
      });
    });

    expect(await userRowCount(user.id)).toBe(1);
    expect(
      await count(
        `SELECT count(*) FROM user_action_tokens WHERE user_id = '${user.id}' AND token_hash = ${byteaSql(tokenHash)}`,
      ),
    ).toBe(1);
    expect(
      await count(`SELECT count(*) FROM email_outbox WHERE to_email = '${user.email.value}'`),
    ).toBe(1);
  });

  it("rejects an email that differs only in letter case with VF_CONFLICT and keeps nothing", async () => {
    const first = newUser(Email.create(`MixedCase-${randomUUID()}@Example.com`));
    await uow.run(null, (s) => s.users.insert(first));

    const second = newUser(Email.create(first.email.value.toLowerCase()));
    const queuedTo = `queued-${randomUUID()}@example.com`;
    await expectDomainCode(
      uow.run(null, async (s) => {
        // Written first, so we can see it is rolled back when the user insert fails.
        await s.outbox.enqueue({
          template: "email_verify",
          toEmail: Email.create(queuedTo),
          payload: { verificationUrl: "https://example.test/verify?token=x" },
        });
        await s.users.insert(second);
      }),
      "VF_CONFLICT",
    );

    expect(await userRowCount(second.id)).toBe(0);
    expect(await count(`SELECT count(*) FROM email_outbox WHERE to_email = '${queuedTo}'`)).toBe(0);
  });

  it("finds a user by email in any letter case and round-trips every field", async () => {
    const user = newUser(Email.create(`Round-Trip-${randomUUID()}@Example.com`));
    await uow.run(null, (s) => s.users.insert(user));

    const loaded = await uow.run(null, (s) =>
      s.users.findForLogin(Email.create(user.email.value.toUpperCase())),
    );

    expect(loaded).not.toBeNull();
    expect(loaded?.id).toBe(user.id);
    expect(loaded?.email.value).toBe(user.email.value);
    expect(loaded?.displayName.value).toBe("Test User");
    expect(loaded?.passwordHash).toBe(user.passwordHash);
    expect(loaded?.securityStamp).toBe(user.securityStamp);
    expect(loaded?.createdAt.getTime()).toBe(NOW.getTime());
    expect(loaded?.updatedAt.getTime()).toBe(NOW.getTime());
    expect(loaded?.emailVerifiedAt).toBeNull();
    expect(loaded?.lockedUntil).toBeNull();
    expect(loaded?.lastLoginAt).toBeNull();
    expect(loaded?.failedLoginCount).toBe(0);
    expect(loaded?.version).toBe(0); // the stored row keeps what the entity says
    expect(loaded?.hasExternalLogin).toBe(false);
  });

  it("returns null for an unknown email", async () => {
    const found = await uow.run(null, (s) => s.users.findForLogin(newEmail()));
    expect(found).toBeNull();
  });

  it("reports hasExternalLogin only when an external login row exists", async () => {
    const user = newUser();
    await uow.run(null, (s) => s.users.insert(user));
    await db.pg.query(
      `INSERT INTO user_external_logins (id, user_id, provider, provider_user_id, created_at) ` +
        `VALUES ('${randomUUID()}', '${user.id}', 'google', '${randomUUID()}', now())`,
    );

    const loaded = await uow.run(user.id, (s) => s.users.findById(user.id));

    expect(loaded?.hasExternalLogin).toBe(true);
  });

  it("rejects an update with a stale version with VF_CONFLICT", async () => {
    const user = newUser();
    await uow.run(null, (s) => s.users.insert(user));

    await expectDomainCode(
      uow.run(user.id, async (s) => {
        const loaded = await s.users.findById(user.id);
        if (loaded === null) throw new Error("user should exist");
        await s.users.update(loaded); // bumps the stored version to 1
        await s.users.update(loaded); // still holds version 0: stale
      }),
      "VF_CONFLICT",
    );
  });

  it("saves lockout fields and bumps the version on update", async () => {
    const user = newUser();
    await uow.run(null, (s) => s.users.insert(user));

    await uow.run(null, async (s) => {
      const loaded = await s.users.findForLogin(user.email);
      if (loaded === null) throw new Error("user should exist");
      loaded.recordFailedLogin(NOW, { maxFailedLogins: 1, lockoutMs: 60_000 });
      await s.users.update(loaded);
    });

    const reloaded = await uow.run(user.id, (s) => s.users.findById(user.id));
    expect(reloaded?.version).toBe(1);
    expect(reloaded?.failedLoginCount).toBe(1);
    expect(reloaded?.lockedUntil?.getTime()).toBe(NOW.getTime() + 60_000);
  });

  it("saves a successful sign-in: counter reset, lock cleared, last_login_at set", async () => {
    const user = newUser();
    await uow.run(null, (s) => s.users.insert(user));
    await uow.run(user.id, async (s) => {
      const loaded = await s.users.findById(user.id);
      if (loaded === null) throw new Error("user should exist");
      loaded.recordFailedLogin(NOW, { maxFailedLogins: 1, lockoutMs: 60_000 });
      await s.users.update(loaded);
    });

    const later = new Date(NOW.getTime() + 2 * 60_000);
    await uow.run(user.id, async (s) => {
      const loaded = await s.users.findById(user.id);
      if (loaded === null) throw new Error("user should exist");
      loaded.recordSuccessfulLogin(later);
      await s.users.update(loaded);
    });

    const reloaded = await uow.run(user.id, (s) => s.users.findById(user.id));
    expect(reloaded?.version).toBe(2);
    expect(reloaded?.failedLoginCount).toBe(0);
    expect(reloaded?.lockedUntil).toBeNull();
    expect(reloaded?.lastLoginAt?.getTime()).toBe(later.getTime());
  });

  it("locks the user row until the unit of work ends", async () => {
    const user = newUser();
    await uow.run(null, (s) => s.users.insert(user));

    let secondGotRow = false;
    const first = uow.run(user.id, async (s) => {
      await s.users.findById(user.id); // takes the lock
      await delay(400);
      expect(secondGotRow).toBe(false); // the second request is still waiting
    });
    await delay(100);
    const second = uow.run(user.id, async (s) => {
      await s.users.findById(user.id);
      secondGotRow = true;
    });

    await Promise.all([first, second]);
    expect(secondGotRow).toBe(true);
  });
});

// ---------- refresh tokens ----------

describe("refresh token store", () => {
  it("finds nothing for an unknown hash", async () => {
    const found = await uow.run(null, (s) => s.refreshTokens.findByHashForUpdate(newHash()));
    expect(found).toBeNull();
  });

  it("round-trips a refresh token, with ip and user agent optional", async () => {
    const user = await seedUser();
    const withDetails = {
      ...newRefreshToken(user.id, randomUUID(), newHash()),
      ip: "203.0.113.5",
      userAgent: "vitest",
    };
    const withoutDetails = newRefreshToken(user.id, randomUUID(), newHash());
    await uow.run(user.id, async (s) => {
      await s.refreshTokens.insert(withDetails);
      await s.refreshTokens.insert(withoutDetails);
    });

    const found = await uow.run(null, (s) =>
      s.refreshTokens.findByHashForUpdate(withDetails.tokenHash),
    );
    const foundPlain = await uow.run(null, (s) =>
      s.refreshTokens.findByHashForUpdate(withoutDetails.tokenHash),
    );

    expect(found).toMatchObject({
      id: withDetails.id,
      userId: user.id,
      familyId: withDetails.familyId,
      revokedAt: null,
      replacedById: null,
    });
    expect(found?.expiresAt.getTime()).toBe(withDetails.expiresAt.getTime());
    expect(foundPlain?.id).toBe(withoutDetails.id);
    expect(
      await db.pg.query(
        // host(), not ip::text: Postgres prints an inet value with its netmask ("/32").
        // masklen = 32 checks that a single host address was stored, not a network.
        `SELECT host(ip) || '|' || masklen(ip) || '|' || user_agent FROM refresh_tokens ` +
          `WHERE id = '${withDetails.id}'`,
      ),
    ).toBe("203.0.113.5|32|vitest");
  });

  it("records the successor when a token is rotated", async () => {
    const user = await seedUser();
    const family = randomUUID();
    const old = newRefreshToken(user.id, family, newHash());
    const successor = newRefreshToken(user.id, family, newHash());
    await uow.run(user.id, async (s) => {
      await s.refreshTokens.insert(old);
      await s.refreshTokens.insert(successor);
      await s.refreshTokens.markReplaced(old.id, successor.id);
    });

    const found = await uow.run(null, (s) => s.refreshTokens.findByHashForUpdate(old.tokenHash));

    expect(found?.replacedById).toBe(successor.id);
  });

  it("revokes every open token in the family once and keeps the first revoked time", async () => {
    const user = await seedUser();
    const family = randomUUID();
    const first = newRefreshToken(user.id, family, newHash());
    const second = newRefreshToken(user.id, family, newHash());
    const otherFamily = newRefreshToken(user.id, randomUUID(), newHash());
    await uow.run(user.id, async (s) => {
      await s.refreshTokens.insert(first);
      await s.refreshTokens.insert(second);
      await s.refreshTokens.insert(otherFamily);
    });

    const firstRevoke = new Date(NOW.getTime() + 1000);
    const secondRevoke = new Date(NOW.getTime() + 60_000);
    await uow.run(user.id, (s) => s.refreshTokens.revokeFamily(family, firstRevoke));
    await uow.run(user.id, (s) => s.refreshTokens.revokeFamily(family, secondRevoke));

    expect(await epochMs("revoked_at", "refresh_tokens", first.id)).toBe(
      String(firstRevoke.getTime()),
    );
    expect(await epochMs("revoked_at", "refresh_tokens", second.id)).toBe(
      String(firstRevoke.getTime()),
    );
    expect(
      await db.pg.query(
        `SELECT revoked_at IS NULL FROM refresh_tokens WHERE id = '${otherFamily.id}'`,
      ),
    ).toBe("t");
  });

  it("lets only one of two concurrent refreshes rotate the same token", async () => {
    const user = await seedUser();
    const family = randomUUID();
    const hash = newHash();
    const tokenId = await seedRefreshToken(user.id, family, hash);

    let signalLocked: () => void = () => undefined;
    const firstHasLock = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });

    // The refresh use case in miniature: lock the token, rotate it only if nobody has yet.
    async function refresh(
      stores: IdentityStores,
      afterLock: () => Promise<void>,
    ): Promise<string> {
      const record = await stores.refreshTokens.findByHashForUpdate(hash);
      if (record === null) throw new Error("token should exist");
      await afterLock();
      if (record.replacedById !== null) return "saw-replaced";
      const successor = newRefreshToken(user.id, family, newHash());
      await stores.refreshTokens.insert(successor);
      await stores.refreshTokens.markReplaced(record.id, successor.id);
      return "rotated";
    }

    const first = uow.run(null, (s) =>
      refresh(s, async () => {
        signalLocked();
        await delay(300); // hold the lock while the second request arrives
      }),
    );
    await firstHasLock;
    const second = uow.run(null, (s) => refresh(s, () => Promise.resolve()));

    expect(await Promise.all([first, second])).toEqual(["rotated", "saw-replaced"]);
    expect(
      await db.pg.query(
        `SELECT replaced_by_id IS NOT NULL FROM refresh_tokens WHERE id = '${tokenId}'`,
      ),
    ).toBe("t");
    expect(await count(`SELECT count(*) FROM refresh_tokens WHERE family_id = '${family}'`)).toBe(
      2,
    );
  });
});

// ---------- action tokens ----------

describe("action token store", () => {
  it("finds nothing for an unknown hash", async () => {
    const found = await uow.run(null, (s) => s.actionTokens.findByHash(newHash(), "email_verify"));
    expect(found).toBeNull();
  });

  it("does not find a token that was issued for another purpose", async () => {
    const user = await seedUser();
    const hash = newHash();
    await seedActionToken(user.id, hash, "password_reset");

    const found = await uow.run(null, (s) => s.actionTokens.findByHash(hash, "email_verify"));

    expect(found).toBeNull();
  });

  it("stores and finds an action token with every field", async () => {
    const user = await seedUser();
    const token = newActionToken(user.id, newHash());
    await uow.run(user.id, (s) => s.actionTokens.insert(token));

    const found = await uow.run(null, (s) =>
      s.actionTokens.findByHash(token.tokenHash, "email_verify"),
    );

    expect(found?.id).toBe(token.id);
    expect(found?.userId).toBe(user.id);
    expect(found?.purpose).toBe("email_verify");
    expect(toHex(found?.tokenHash ?? new Uint8Array())).toBe(toHex(token.tokenHash));
    expect(found?.expiresAt.getTime()).toBe(token.expiresAt.getTime());
    expect(found?.createdAt.getTime()).toBe(NOW.getTime());
    expect(found?.usedAt).toBeNull();
  });

  it("lets a token be marked used once and refuses the second time with VF_TOKEN_INVALID", async () => {
    const user = await seedUser();
    const token = newActionToken(user.id, newHash());
    await uow.run(user.id, (s) => s.actionTokens.insert(token));

    await uow.run(null, async (s) => {
      const found = await s.actionTokens.findByHash(token.tokenHash, "email_verify");
      if (found === null) throw new Error("token should exist");
      found.markUsed(NOW);
      await s.actionTokens.markUsed(found);
    });
    expect(await epochMs("used_at", "user_action_tokens", token.id)).toBe(String(NOW.getTime()));

    // Another request that read the token before it was used tries to spend it again.
    await expectDomainCode(
      uow.run(user.id, (s) =>
        s.actionTokens.markUsed(
          ActionToken.restore({
            id: token.id,
            userId: user.id,
            purpose: "email_verify",
            tokenHash: token.tokenHash,
            expiresAt: token.expiresAt,
            usedAt: new Date(NOW.getTime() + 1000),
            createdAt: NOW,
          }),
        ),
      ),
      "VF_TOKEN_INVALID",
    );
  });

  it("marks only the older unused tokens of the user and purpose as used", async () => {
    const user = await seedUser();
    const older = newActionToken(user.id, newHash());
    await uow.run(user.id, (s) => s.actionTokens.insert(older));

    await uow.run(user.id, async (s) => {
      await s.actionTokens.invalidateOpen(user.id, "email_verify", NOW);
    });
    const newer = newActionToken(user.id, newHash());
    await uow.run(user.id, (s) => s.actionTokens.insert(newer));

    expect(await epochMs("used_at", "user_action_tokens", older.id)).toBe(String(NOW.getTime()));
    expect(
      await db.pg.query(`SELECT used_at IS NULL FROM user_action_tokens WHERE id = '${newer.id}'`),
    ).toBe("t");
  });

  it("counts tokens made at or after the given time", async () => {
    const user = await seedUser();
    const since = new Date(NOW.getTime() - HOUR_MS);
    await uow.run(user.id, async (s) => {
      await s.actionTokens.insert(
        newActionToken(user.id, newHash(), new Date(since.getTime() - 1)),
      );
      await s.actionTokens.insert(newActionToken(user.id, newHash(), since)); // exactly at: counted
      await s.actionTokens.insert(newActionToken(user.id, newHash(), NOW));
    });

    const counted = await uow.run(user.id, (s) =>
      s.actionTokens.countSince(user.id, "email_verify", since),
    );

    expect(counted).toBe(2);
  });
});

// ---------- email outbox ----------

describe("email outbox", () => {
  it("stores the payload encrypted: no token or email in the stored bytes, and the AAD binds the row", async () => {
    const user = newUser();
    const token = `tok-${randomBytes(12).toString("hex")}`;
    const payload = { verificationUrl: `https://example.test/verify?token=${token}` };
    await uow.run(null, async (s) => {
      await s.users.insert(user);
      await s.outbox.enqueue({ template: "email_verify", toEmail: user.email, payload });
    });

    const where = `to_email = '${user.email.value}'`;
    const rowId = await db.pg.query(`SELECT id FROM email_outbox WHERE ${where}`);
    const storedHex = await db.pg.query(
      `SELECT encode(payload_enc, 'hex') FROM email_outbox WHERE ${where}`,
    );
    const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

    expect(storedHex).not.toContain(toHex(utf8(token)));
    expect(storedHex).not.toContain(toHex(utf8(user.email.value)));
    expect(await db.pg.query(`SELECT template FROM email_outbox WHERE ${where}`)).toBe(
      "email_verify",
    );
    expect(await db.pg.query(`SELECT status FROM email_outbox WHERE ${where}`)).toBe("queued");
    expect(await db.pg.query(`SELECT workspace_id IS NULL FROM email_outbox WHERE ${where}`)).toBe(
      "t",
    );

    const sealed = new Uint8Array(Buffer.from(storedHex, "hex"));
    const template = await db.pg.query(`SELECT template FROM email_outbox WHERE ${where}`);
    const toEmail = await db.pg.query(`SELECT to_email FROM email_outbox WHERE ${where}`);
    const opened = openWithAad(KEY, sealed, outboxAssociatedData({ id: rowId, template, toEmail }));
    expect(JSON.parse(new TextDecoder().decode(opened))).toEqual(payload);

    // Copying the payload into another row must not decrypt: the row id is part of the seal.
    expect(() =>
      openWithAad(KEY, sealed, outboxAssociatedData({ id: randomUUID(), template, toEmail })),
    ).toThrow(DecryptionError);
  });

  it("fails to decrypt after the recipient on the row is changed (the address is part of the seal)", async () => {
    const user = newUser();
    const payload = { verificationUrl: "https://example.test/verify?token=abc" };
    await uow.run(null, async (s) => {
      await s.users.insert(user);
      await s.outbox.enqueue({ template: "email_verify", toEmail: user.email, payload });
    });
    const where = `to_email = '${user.email.value}'`;
    const rowId = await db.pg.query(`SELECT id FROM email_outbox WHERE ${where}`);
    const template = await db.pg.query(`SELECT template FROM email_outbox WHERE ${where}`);
    const storedHex = await db.pg.query(
      `SELECT encode(payload_enc, 'hex') FROM email_outbox WHERE ${where}`,
    );
    const sealed = new Uint8Array(Buffer.from(storedHex, "hex"));

    // Control: with the original recipient the payload opens, so the failure below is the change.
    const originalTo = await db.pg.query(`SELECT to_email FROM email_outbox WHERE id = '${rowId}'`);
    const opened = openWithAad(
      KEY,
      sealed,
      outboxAssociatedData({ id: rowId, template, toEmail: originalTo }),
    );
    expect(JSON.parse(new TextDecoder().decode(opened))).toEqual(payload);

    const attacker = `attacker-${randomUUID()}@example.com`;
    await db.pg.query(`UPDATE email_outbox SET to_email = '${attacker}' WHERE id = '${rowId}'`);
    const changedTo = await db.pg.query(`SELECT to_email FROM email_outbox WHERE id = '${rowId}'`);

    expect(changedTo).toBe(attacker);
    expect(() =>
      openWithAad(KEY, sealed, outboxAssociatedData({ id: rowId, template, toEmail: changedTo })),
    ).toThrow(DecryptionError);
  });

  it("rolls back the user insert when the outbox insert fails", async () => {
    const user = newUser();
    await db.pg.query(`REVOKE INSERT ON email_outbox FROM s4_app`);
    try {
      const error = await errorOf(
        uow.run(null, async (s) => {
          await s.users.insert(user);
          await s.outbox.enqueue({
            template: "email_verify",
            toEmail: user.email,
            payload: { verificationUrl: "https://example.test/verify?token=y" },
          });
        }),
      );
      expect(error).not.toBeNull();
    } finally {
      await db.pg.query(`GRANT INSERT ON email_outbox TO s4_app`);
    }

    expect(await userRowCount(user.id)).toBe(0);
  });
});

// ---------- the unit of work itself ----------

describe("unit of work", () => {
  it("keeps nothing when the work throws", async () => {
    const user = newUser();

    const error = await errorOf(
      uow.run(null, async (s) => {
        await s.users.insert(user);
        throw new Error("something went wrong after the insert");
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(await userRowCount(user.id)).toBe(0);
  });

  it("rejects a store used after its unit of work ended", async () => {
    const user = await seedUser();
    let kept: IdentityStores | null = null;
    await uow.run(user.id, (s) => {
      kept = s;
      return Promise.resolve();
    });
    const ended = kept as IdentityStores | null;
    if (ended === null) throw new Error("the unit of work should have run");

    expect(await errorOf(ended.users.findById(user.id))).not.toBeNull();
    expect(
      await errorOf(
        ended.outbox.enqueue({
          template: "email_verify",
          toEmail: newEmail(),
          payload: { verificationUrl: "https://example.test/verify?token=z" },
        }),
      ),
    ).not.toBeNull();
  });
});
