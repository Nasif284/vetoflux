import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ActionToken } from "../../domain/action-token.ts";
import { DisplayName } from "../../domain/display-name.ts";
import { Email } from "../../domain/email.ts";
import { User } from "../../domain/user.ts";
import type { IdentityStores } from "../../application/ports/identity-unit-of-work.ts";
import type { NewRefreshToken } from "../../application/ports/refresh-token-store.ts";
import { InMemoryIdentityDb } from "./in-memory-identity-db.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");

function at(offsetMs: number): Date {
  return new Date(NOW.getTime() + offsetMs);
}

function makeUser(id = "user-1", email = "ada@example.com"): User {
  return User.register({
    id,
    email: Email.create(email),
    displayName: DisplayName.create("Ada"),
    passwordHash: "$argon2id$hash",
    securityStamp: "stamp-1",
    now: NOW,
  });
}

function hashOf(byte: number): Uint8Array {
  return new Uint8Array(32).fill(byte);
}

function makeRefresh(overrides: Partial<NewRefreshToken> = {}): NewRefreshToken {
  return {
    id: "rt-1",
    userId: "user-1",
    familyId: "family-1",
    tokenHash: hashOf(1),
    expiresAt: at(1_000_000),
    createdAt: NOW,
    ip: null,
    userAgent: null,
    ...overrides,
  };
}

function makeActionToken(
  overrides: { id?: string; userId?: string; hash?: Uint8Array; now?: Date } = {},
): ActionToken {
  return ActionToken.issue({
    id: overrides.id ?? "at-1",
    userId: overrides.userId ?? "user-1",
    purpose: "email_verify",
    tokenHash: overrides.hash ?? hashOf(9),
    now: overrides.now ?? NOW,
  });
}

async function expectConflict(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe("VF_CONFLICT");
}

async function seedUser(db: InMemoryIdentityDb, user = makeUser()): Promise<void> {
  await db.run(null, async (s) => {
    await s.users.insert(user);
  });
}

describe("InMemoryIdentityDb unit of work", () => {
  it("keeps writes when work resolves and returns the value of work", async () => {
    const db = new InMemoryIdentityDb();

    const result = await db.run(null, async (s) => {
      await s.users.insert(makeUser());
      await s.refreshTokens.insert(makeRefresh());
      await s.actionTokens.insert(makeActionToken());
      await s.outbox.enqueue({
        template: "email_verify",
        toEmail: Email.create("ada@example.com"),
        payload: { verificationUrl: "https://example.com/v?t=x" },
      });
      return "done";
    });

    expect(result).toBe("done");
    expect(db.users()).toHaveLength(1);
    expect(db.refreshTokens()).toHaveLength(1);
    expect(db.actionTokens()).toHaveLength(1);
    expect(db.outbox()).toHaveLength(1);
  });

  it("keeps nothing and rethrows the same error when work throws", async () => {
    const db = new InMemoryIdentityDb();
    const boom = new Error("boom");

    await expect(
      db.run(null, async (s) => {
        await s.users.insert(makeUser());
        await s.refreshTokens.insert(makeRefresh());
        await s.actionTokens.insert(makeActionToken());
        await s.outbox.enqueue({
          template: "email_verify",
          toEmail: Email.create("ada@example.com"),
          payload: { verificationUrl: "https://example.com/v?t=x" },
        });
        throw boom;
      }),
    ).rejects.toBe(boom);

    expect(db.users()).toEqual([]);
    expect(db.refreshTokens()).toEqual([]);
    expect(db.actionTokens()).toEqual([]);
    expect(db.outbox()).toEqual([]);
  });

  it("rolls back user and action token when the outbox enqueue fails", async () => {
    const db = new InMemoryIdentityDb();
    const failure = new Error("outbox down");
    db.failNextEnqueue(failure);

    await expect(
      db.run(null, async (s) => {
        await s.users.insert(makeUser());
        await s.actionTokens.insert(makeActionToken());
        await s.outbox.enqueue({
          template: "email_verify",
          toEmail: Email.create("ada@example.com"),
          payload: { verificationUrl: "https://example.com/v?t=x" },
        });
      }),
    ).rejects.toBe(failure);

    expect(db.users()).toEqual([]);
    expect(db.actionTokens()).toEqual([]);
    expect(db.outbox()).toEqual([]);
  });

  it("makes only the next enqueue fail", async () => {
    const db = new InMemoryIdentityDb();
    db.failNextEnqueue(new Error("once"));
    const email = {
      template: "email_verify",
      toEmail: Email.create("ada@example.com"),
      payload: { verificationUrl: "https://example.com/v?t=x" },
    } as const;

    await expect(db.run(null, (s) => s.outbox.enqueue(email))).rejects.toThrow("once");
    await db.run(null, (s) => s.outbox.enqueue(email));

    expect(db.outbox()).toHaveLength(1);
  });

  it("runs one unit of work at a time, so the second sees the first's committed writes", async () => {
    const db = new InMemoryIdentityDb();
    const order: string[] = [];

    const first = db.run(null, async (s) => {
      order.push("first start");
      await s.users.insert(makeUser());
      // Yield several times so an overlapping second run would get in.
      for (let i = 0; i < 5; i += 1) {
        await Promise.resolve();
      }
      await s.refreshTokens.insert(makeRefresh());
      order.push("first end");
    });
    const second = db.run(null, async (s) => {
      order.push("second start");
      const user = await s.users.findById("user-1");
      const token = await s.refreshTokens.findByHashForUpdate(hashOf(1));
      return { user, token };
    });

    const seen = await second;
    await first;

    expect(order).toEqual(["first start", "first end", "second start"]);
    expect(seen.user?.id).toBe("user-1");
    expect(seen.token?.id).toBe("rt-1");
  });

  it("lets a later run start after an earlier run failed", async () => {
    const db = new InMemoryIdentityDb();
    const failing = db.run(null, async () => {
      await Promise.resolve();
      throw new Error("first fails");
    });
    const next = db.run(null, async (s) => {
      await s.users.insert(makeUser());
      return "ok";
    });

    await expect(failing).rejects.toThrow("first fails");
    await expect(next).resolves.toBe("ok");
    expect(db.users()).toHaveLength(1);
  });

  it("refuses a store used after its run has finished", async () => {
    const db = new InMemoryIdentityDb();
    let escaped: IdentityStores | null = null;
    await db.run(null, (s) => {
      escaped = s;
      return Promise.resolve();
    });
    const stores = escaped as IdentityStores | null;
    expect(stores).not.toBeNull();
    if (stores === null) return;

    await expect((async () => stores.users.findById("user-1"))()).rejects.toThrow();
    await expect((async () => stores.users.insert(makeUser()))()).rejects.toThrow();
    await expect(
      (async () => stores.refreshTokens.findByHashForUpdate(hashOf(1)))(),
    ).rejects.toThrow();
    await expect((async () => stores.actionTokens.insert(makeActionToken()))()).rejects.toThrow();
    await expect(
      (async () =>
        stores.outbox.enqueue({
          template: "email_verify",
          toEmail: Email.create("ada@example.com"),
          payload: { verificationUrl: "https://example.com/v?t=x" },
        }))(),
    ).rejects.toThrow();
    expect(db.users()).toEqual([]);
  });

  it("returns copies from the test hooks", async () => {
    const db = new InMemoryIdentityDb();
    await seedUser(db);

    db.users().pop();

    expect(db.users()).toHaveLength(1);
  });
});

describe("InMemoryIdentityDb users", () => {
  it.each(["ada@example.com", "ADA@EXAMPLE.COM", "Ada@Example.Com"])(
    "refuses a taken email in any letter case (%s) with VF_CONFLICT",
    async (again) => {
      const db = new InMemoryIdentityDb();
      await seedUser(db);

      await expectConflict(db.run(null, (s) => s.users.insert(makeUser("user-2", again))));

      expect(db.users()).toHaveLength(1);
    },
  );

  it("saves an update and bumps the version", async () => {
    const db = new InMemoryIdentityDb();
    await seedUser(db);

    await db.run("user-1", async (s) => {
      const user = await s.users.findById("user-1");
      if (user === null) throw new Error("user missing");
      user.recordFailedLogin(NOW);
      await s.users.update(user);
    });

    const stored = await db.run("user-1", (s) => s.users.findById("user-1"));
    expect(stored?.version).toBe(1);
    expect(stored?.failedLoginCount).toBe(1);
  });

  it("refuses an update with a stale version and changes nothing", async () => {
    const db = new InMemoryIdentityDb();
    await seedUser(db);

    await db.run("user-1", async (s) => {
      const fresh = await s.users.findById("user-1");
      if (fresh === null) throw new Error("user missing");
      const stale = await s.users.findById("user-1");
      if (stale === null) throw new Error("user missing");
      fresh.recordFailedLogin(NOW);
      await s.users.update(fresh);

      stale.recordFailedLogin(NOW);
      stale.recordFailedLogin(NOW);
      await expectConflict(s.users.update(stale));
    });

    const stored = db.users()[0];
    expect(stored?.version).toBe(1);
    expect(stored?.failedLoginCount).toBe(1);
  });

  it("finds a user for login in any letter case", async () => {
    const db = new InMemoryIdentityDb();
    await seedUser(db);

    const found = await db.run(null, (s) => s.users.findForLogin(Email.create("ADA@Example.COM")));

    expect(found?.id).toBe("user-1");
  });

  it("returns null when the user is absent", async () => {
    const db = new InMemoryIdentityDb();

    await db.run(null, async (s) => {
      expect(await s.users.findById("nobody")).toBeNull();
      expect(await s.users.findForLogin(Email.create("nobody@example.com"))).toBeNull();
    });
  });

  it("returns copies, so changing a found user without update keeps the stored state", async () => {
    const db = new InMemoryIdentityDb();
    await seedUser(db);

    await db.run("user-1", async (s) => {
      const user = await s.users.findById("user-1");
      if (user === null) throw new Error("user missing");
      user.recordFailedLogin(NOW);
      expect(user.failedLoginCount).toBe(1);

      const again = await s.users.findById("user-1");
      expect(again?.failedLoginCount).toBe(0);
    });

    expect(db.users()[0]?.failedLoginCount).toBe(0);
  });

  it("does not keep the caller's object after insert", async () => {
    const db = new InMemoryIdentityDb();
    const user = makeUser();
    await seedUser(db, user);

    user.recordFailedLogin(NOW);

    expect(db.users()[0]?.failedLoginCount).toBe(0);
  });
});

describe("InMemoryIdentityDb refresh tokens", () => {
  it("finds a token by hash bytes, not by object identity", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, (s) => s.refreshTokens.insert(makeRefresh()));

    const record = await db.run(null, (s) => s.refreshTokens.findByHashForUpdate(hashOf(1)));

    expect(record).toEqual({
      id: "rt-1",
      userId: "user-1",
      familyId: "family-1",
      expiresAt: at(1_000_000),
      revokedAt: null,
      replacedById: null,
    });
  });

  it("returns null for different hash bytes", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, (s) => s.refreshTokens.insert(makeRefresh()));

    const other = hashOf(1);
    other[31] = 2;
    const record = await db.run(null, (s) => s.refreshTokens.findByHashForUpdate(other));

    expect(record).toBeNull();
  });

  it("sets replacedById with markReplaced", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, async (s) => {
      await s.refreshTokens.insert(makeRefresh());
      await s.refreshTokens.insert(makeRefresh({ id: "rt-2", tokenHash: hashOf(2) }));
      await s.refreshTokens.markReplaced("rt-1", "rt-2");
    });

    const record = await db.run(null, (s) => s.refreshTokens.findByHashForUpdate(hashOf(1)));
    expect(record?.replacedById).toBe("rt-2");
    expect(db.refreshTokens().find((t) => t.id === "rt-2")?.replacedById).toBeNull();
  });

  it("revokes only the unrevoked tokens of the given family", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, async (s) => {
      await s.refreshTokens.insert(makeRefresh({ id: "a1", tokenHash: hashOf(1) }));
      await s.refreshTokens.insert(makeRefresh({ id: "a2", tokenHash: hashOf(2) }));
      await s.refreshTokens.insert(
        makeRefresh({ id: "b1", tokenHash: hashOf(3), familyId: "family-2" }),
      );
    });

    await db.run(null, (s) => s.refreshTokens.revokeFamily("family-1", at(10)));

    const byId = new Map(db.refreshTokens().map((t) => [t.id, t]));
    expect(byId.get("a1")?.revokedAt).toEqual(at(10));
    expect(byId.get("a2")?.revokedAt).toEqual(at(10));
    expect(byId.get("b1")?.revokedAt).toBeNull();
  });

  it("keeps an earlier revokedAt and changes nothing when run twice", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, (s) => s.refreshTokens.insert(makeRefresh({ id: "a1" })));
    await db.run(null, (s) => s.refreshTokens.revokeFamily("family-1", at(10)));
    await db.run(null, (s) =>
      s.refreshTokens.insert(makeRefresh({ id: "a2", tokenHash: hashOf(2) })),
    );

    await db.run(null, (s) => s.refreshTokens.revokeFamily("family-1", at(20)));
    const afterSecond = db.refreshTokens();
    await db.run(null, (s) => s.refreshTokens.revokeFamily("family-1", at(30)));

    const byId = new Map(db.refreshTokens().map((t) => [t.id, t]));
    expect(byId.get("a1")?.revokedAt).toEqual(at(10));
    expect(byId.get("a2")?.revokedAt).toEqual(at(20));
    expect(db.refreshTokens()).toEqual(afterSecond);
  });

  it("does not let a changed input hash change the stored token", async () => {
    const db = new InMemoryIdentityDb();
    const hash = hashOf(1);
    await db.run(null, (s) => s.refreshTokens.insert(makeRefresh({ tokenHash: hash })));

    hash.fill(7);

    const record = await db.run(null, (s) => s.refreshTokens.findByHashForUpdate(hashOf(1)));
    expect(record?.id).toBe("rt-1");
  });
});

describe("InMemoryIdentityDb action tokens", () => {
  it("finds a token by hash and purpose, null when the hash differs", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, (s) => s.actionTokens.insert(makeActionToken()));

    await db.run(null, async (s) => {
      const found = await s.actionTokens.findByHash(new Uint8Array(hashOf(9)), "email_verify");
      expect(found?.id).toBe("at-1");
      expect(await s.actionTokens.findByHash(hashOf(8), "email_verify")).toBeNull();
    });
  });

  it("marks unused tokens of that user and purpose as used, leaving the rest alone", async () => {
    const db = new InMemoryIdentityDb();
    const alreadyUsed = makeActionToken({ id: "used", hash: hashOf(2) });
    alreadyUsed.markUsed(at(5));
    await db.run(null, async (s) => {
      await s.actionTokens.insert(makeActionToken({ id: "open", hash: hashOf(1) }));
      await s.actionTokens.insert(alreadyUsed);
      await s.actionTokens.insert(
        makeActionToken({ id: "other-user", userId: "user-2", hash: hashOf(3) }),
      );
    });

    await db.run(null, (s) => s.actionTokens.invalidateOpen("user-1", "email_verify", at(100)));

    const byId = new Map(db.actionTokens().map((t) => [t.id, t]));
    expect(byId.get("open")?.usedAt).toEqual(at(100));
    expect(byId.get("used")?.usedAt).toEqual(at(5));
    expect(byId.get("other-user")?.usedAt).toBeNull();
  });

  it("saves usedAt with markUsed", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, (s) => s.actionTokens.insert(makeActionToken()));

    await db.run(null, async (s) => {
      const token = await s.actionTokens.findByHash(hashOf(9), "email_verify");
      if (token === null) throw new Error("token missing");
      token.markUsed(at(50));
      await s.actionTokens.markUsed(token);
    });

    expect(db.actionTokens()[0]?.usedAt).toEqual(at(50));
  });

  it("throws VF_TOKEN_INVALID when the stored token was already used (race)", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, (s) => s.actionTokens.insert(makeActionToken()));

    await db.run(null, async (s) => {
      // Two requests loaded the same unused token; both mark it used in memory.
      const one = await s.actionTokens.findByHash(hashOf(9), "email_verify");
      const two = await s.actionTokens.findByHash(hashOf(9), "email_verify");
      if (one === null || two === null) throw new Error("token missing");
      one.markUsed(at(50));
      two.markUsed(at(60));

      await s.actionTokens.markUsed(one);
      const error = await s.actionTokens.markUsed(two).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_TOKEN_INVALID");
    });

    expect(db.actionTokens()[0]?.usedAt).toEqual(at(50));
  });

  it("counts tokens of that user and purpose created at or after since", async () => {
    const db = new InMemoryIdentityDb();
    await db.run(null, async (s) => {
      await s.actionTokens.insert(makeActionToken({ id: "early", hash: hashOf(1), now: at(-1) }));
      await s.actionTokens.insert(makeActionToken({ id: "edge", hash: hashOf(2), now: at(0) }));
      await s.actionTokens.insert(makeActionToken({ id: "late", hash: hashOf(3), now: at(10) }));
      await s.actionTokens.insert(
        makeActionToken({ id: "other", userId: "user-2", hash: hashOf(4), now: at(10) }),
      );
    });

    const count = await db.run(null, (s) =>
      s.actionTokens.countSince("user-1", "email_verify", NOW),
    );

    expect(count).toBe(2);
  });

  it("counts zero when nothing matches", async () => {
    const db = new InMemoryIdentityDb();

    const count = await db.run(null, (s) =>
      s.actionTokens.countSince("user-1", "email_verify", NOW),
    );

    expect(count).toBe(0);
  });
});
