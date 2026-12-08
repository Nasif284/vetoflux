import { DomainError, isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { User } from "../../../../src/modules/identity/domain/entities/user.entity.ts";
import { LockoutPolicy } from "../../../../src/modules/identity/domain/services/lockout-policy.ts";
import { DisplayName } from "../../../../src/modules/identity/domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../src/modules/identity/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../../../src/modules/identity/domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import { PrismaUserRepository } from "../../../../src/modules/identity/infrastructure/prisma/repositories/prisma-user.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";
const HASH_A = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$aGFzaC1hLWhhc2gtYQ";
const CREATED_AT = new Date("2026-01-02T03:04:05.678Z");
const NOW = new Date("2026-12-08T10:00:00.000Z");

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

interface UserOverrides {
  id?: string;
  email?: string;
  displayName?: string;
}

function newPasswordUser(overrides: UserOverrides = {}): User {
  return User.registerWithPassword({
    id: UserId.create(overrides.id ?? USER_A),
    email: EmailAddress.create(overrides.email ?? EMAIL_A),
    displayName: DisplayName.create(overrides.displayName ?? "Alice"),
    passwordHash: PasswordHash.create(HASH_A),
    securityStamp: "stamp-a",
    now: CREATED_AT,
  });
}

function newGoogleUser(): User {
  return User.registerFromGoogle({
    id: UserId.create(USER_A),
    email: EmailAddress.create(EMAIL_A),
    displayName: DisplayName.create("Alice"),
    securityStamp: "stamp-g",
    now: CREATED_AT,
  });
}

// Inserts the row directly as the superuser, so these tests do not depend on `add`.
function seedUser(admin: PrismaClient, user: User): Promise<number> {
  const passwordHash = user.passwordHash === null ? null : user.passwordHash.value;
  return admin.$executeRaw`
    INSERT INTO users
      (id, email, display_name, password_hash, security_stamp, email_verified_at,
       failed_login_count, locked_until, last_login_at, created_at, updated_at, version)
    VALUES
      (${user.id.value}::uuid, ${user.email.value}::citext, ${user.displayName.value},
       ${passwordHash}, ${user.securityStamp}, ${user.emailVerifiedAt}::timestamptz,
       ${user.failedLoginCount}, ${user.lockedUntil}::timestamptz, ${user.lastLoginAt}::timestamptz,
       ${user.createdAt}::timestamptz, now(), ${user.version})`;
}

interface StoredUser {
  email: string;
  failedLoginCount: number;
  lastLoginAt: Date | null;
  version: number;
}

async function readStoredUser(admin: PrismaClient, id: string): Promise<StoredUser> {
  const rows = await admin.$queryRaw<StoredUser[]>`
    SELECT email::text AS "email", failed_login_count AS "failedLoginCount",
           last_login_at AS "lastLoginAt", version
    FROM users WHERE id = ${id}::uuid`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`test setup: no user ${id}`);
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

async function expectDomainError(work: Promise<unknown>, code: string): Promise<DomainError> {
  const error = await rejectionOf(work);
  if (!isDomainError(error)) {
    throw new Error("expected a DomainError", { cause: error });
  }
  expect(error.code).toBe(code);
  return error;
}

function expectSameUser(actual: User, expected: User): void {
  expect(actual.id.value).toBe(expected.id.value);
  expect(actual.email.value).toBe(expected.email.value);
  expect(actual.displayName.value).toBe(expected.displayName.value);
  expect(actual.passwordHash?.value ?? null).toBe(expected.passwordHash?.value ?? null);
  expect(actual.securityStamp).toBe(expected.securityStamp);
  expect(actual.emailVerifiedAt?.getTime() ?? null).toBe(
    expected.emailVerifiedAt?.getTime() ?? null,
  );
  expect(actual.failedLoginCount).toBe(expected.failedLoginCount);
  expect(actual.lockedUntil?.getTime() ?? null).toBe(expected.lockedUntil?.getTime() ?? null);
  expect(actual.lastLoginAt?.getTime() ?? null).toBe(expected.lastLoginAt?.getTime() ?? null);
  expect(actual.createdAt.getTime()).toBe(expected.createdAt.getTime());
  expect(actual.version).toBe(expected.version);
}

function requireUser(user: User | null): User {
  if (user === null) {
    throw new Error("expected the user to exist");
  }
  return user;
}

describe("PrismaUserRepository", () => {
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

  function findAs(userId: string, id: string): Promise<User | null> {
    return withUser(app, userId, (tx) => new PrismaUserRepository(tx).findById(UserId.create(id)));
  }

  function saveAs(userId: string, user: User): Promise<void> {
    return withUser(app, userId, (tx) => new PrismaUserRepository(tx).save(user));
  }

  it("add refuses an email that differs only by letter case with VF_CONFLICT", async () => {
    await seedUser(admin, newPasswordUser({ email: "Alice@Example.com" }));
    const other = newPasswordUser({
      id: USER_B,
      email: "ALICE@example.com",
      displayName: "Mallory",
    });

    const error = await expectDomainError(
      withUser(app, USER_B, (tx) => new PrismaUserRepository(tx).add(other)),
      "VF_CONFLICT",
    );

    expect(error.message.toLowerCase()).not.toContain("alice@example.com");
    const stored = await readStoredUser(admin, USER_A);
    expect(stored.email).toBe("Alice@Example.com");
    expect(stored.version).toBe(1);
  });

  it("add of an existing id is not reported as VF_CONFLICT", async () => {
    await seedUser(admin, newPasswordUser());
    const sameId = newPasswordUser({ email: "other@example.com" });

    const error = await rejectionOf(
      withUser(app, USER_A, (tx) => new PrismaUserRepository(tx).add(sameId)),
    );

    expect(isDomainError(error) && error.code === "VF_CONFLICT").toBe(false);
  });

  it("findById returns null for an unknown id", async () => {
    expect(await findAs(USER_A, USER_A)).toBeNull();
  });

  it("findById returns null for another user's row (RLS)", async () => {
    await seedUser(admin, newPasswordUser({ id: USER_B, email: EMAIL_B, displayName: "Bob" }));

    expect(await findAs(USER_A, USER_B)).toBeNull();
  });

  it("save with a stale version fails with VF_VERSION_CONFLICT and changes nothing", async () => {
    await seedUser(admin, newPasswordUser());
    const first = requireUser(await findAs(USER_A, USER_A));
    const second = requireUser(await findAs(USER_A, USER_A));
    first.recordSuccessfulLogin(NOW);
    second.recordFailedLogin(NOW, new LockoutPolicy());

    await saveAs(USER_A, first);
    await expectDomainError(saveAs(USER_A, second), "VF_VERSION_CONFLICT");

    const stored = await readStoredUser(admin, USER_A);
    expect(stored.version).toBe(2);
    expect(stored.failedLoginCount).toBe(0);
    expect(stored.lastLoginAt?.getTime()).toBe(NOW.getTime());
  });

  it("save writes the changed fields and increments the version", async () => {
    await seedUser(admin, newPasswordUser());
    const user = requireUser(await findAs(USER_A, USER_A));
    user.recordFailedLogin(NOW, new LockoutPolicy({ maxFailures: 1 }));
    user.markEmailVerified(NOW);

    await saveAs(USER_A, user);

    const reloaded = requireUser(await findAs(USER_A, USER_A));
    expect(reloaded.failedLoginCount).toBe(1);
    expect(reloaded.lockedUntil?.getTime()).toBe(
      new LockoutPolicy({ maxFailures: 1 }).lockedUntil(NOW).getTime(),
    );
    expect(reloaded.emailVerifiedAt?.getTime()).toBe(NOW.getTime());
    expect(reloaded.version).toBe(2);
  });

  it("save of another user's row fails", async () => {
    await seedUser(admin, newPasswordUser());
    await seedUser(admin, newPasswordUser({ id: USER_B, email: EMAIL_B, displayName: "Bob" }));
    const userA = requireUser(await findAs(USER_A, USER_A));
    userA.recordSuccessfulLogin(NOW);

    await expectDomainError(saveAs(USER_B, userA), "VF_VERSION_CONFLICT");

    const stored = await readStoredUser(admin, USER_A);
    expect(stored.version).toBe(1);
    expect(stored.lastLoginAt).toBeNull();
  });

  it("findByIdForUpdate returns null for an unknown id", async () => {
    const user = await withUser(app, USER_A, (tx) =>
      new PrismaUserRepository(tx).findByIdForUpdate(UserId.create(USER_A)),
    );

    expect(user).toBeNull();
  });

  it("findByIdForUpdate locks the row until the transaction ends", async () => {
    await seedUser(admin, newPasswordUser());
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
      await new PrismaUserRepository(tx).findByIdForUpdate(UserId.create(USER_A));
      markLocked();
      await released;
      events.push("first-transaction-ends");
    });

    try {
      await locked;
      const second = withUser(app, USER_A, async (tx) => {
        const user = await new PrismaUserRepository(tx).findByIdForUpdate(UserId.create(USER_A));
        events.push("second-read-returns");
        return user;
      });

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(events).toEqual([]);

      release();
      const secondUser = await second;
      await first;

      expect(events).toEqual(["first-transaction-ends", "second-read-returns"]);
      expect(secondUser?.id.value).toBe(USER_A);
    } finally {
      release();
      await first;
    }
  });

  it("add then findById returns an equal user for a password user", async () => {
    const user = User.restore({
      id: UserId.create(USER_A),
      email: EmailAddress.create(EMAIL_A),
      displayName: DisplayName.create("Alice"),
      passwordHash: PasswordHash.create(HASH_A),
      securityStamp: "stamp-a",
      emailVerifiedAt: new Date("2026-02-03T04:05:06.789Z"),
      failedLoginCount: 3,
      lockedUntil: new Date("2026-12-09T01:02:03.004Z"),
      lastLoginAt: new Date("2026-11-30T12:13:14.015Z"),
      createdAt: CREATED_AT,
      version: 1,
    });

    await withUser(app, USER_A, (tx) => new PrismaUserRepository(tx).add(user));

    expectSameUser(requireUser(await findAs(USER_A, USER_A)), user);
  });

  it("add then findById returns an equal user for a Google user", async () => {
    const user = newGoogleUser();

    await withUser(app, USER_A, (tx) => new PrismaUserRepository(tx).add(user));

    const loaded = requireUser(await findAs(USER_A, USER_A));
    expect(loaded.passwordHash).toBeNull();
    expectSameUser(loaded, user);
  });
});
