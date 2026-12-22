import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { GetUserProfileUseCase } from "./get-user-profile.use-case.ts";

const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const OTHER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const getUserProfile = new GetUserProfileUseCase({ transaction });

  function seedUser(id: string): void {
    const userId = UserId.create(id);
    store.users.set(
      userId.value,
      User.registerWithPassword({
        id: userId,
        email: EmailAddress.create("ada@example.com"),
        displayName: DisplayName.create("Ada Lovelace"),
        passwordHash: PasswordHash.create("$argon2id$fake$seed"),
        securityStamp: "stamp-1",
        now: new Date("2026-12-08T10:00:00Z"),
      }),
    );
  }

  return { store, transaction, getUserProfile, seedUser };
}

describe("GetUserProfile", () => {
  it("returns null for an unknown user id", async () => {
    const { getUserProfile, seedUser } = setup();
    seedUser(OTHER_USER_ID);

    await expect(getUserProfile.execute({ userId: USER_ID })).resolves.toBeNull();
  });

  it("rejects a malformed user id with VF_VALIDATION_FAILED and opens no transaction", async () => {
    const { getUserProfile, transaction } = setup();

    await expect(getUserProfile.execute({ userId: "not-a-uuid" })).rejects.toMatchObject({
      code: "VF_VALIDATION_FAILED",
    });
    expect(transaction.usersSeen).toEqual([]);
  });

  it("reads the user inside asUser with that same user id", async () => {
    const { getUserProfile, transaction, seedUser } = setup();
    seedUser(USER_ID);

    await getUserProfile.execute({ userId: USER_ID.toUpperCase() });

    expect(transaction.usersSeen.map((seen) => seen.value)).toEqual([USER_ID]);
  });

  it("returns userId, email and displayName as plain strings for an existing user", async () => {
    const { getUserProfile, seedUser } = setup();
    seedUser(USER_ID);

    const profile = await getUserProfile.execute({ userId: USER_ID.toUpperCase() });

    expect(typeof profile?.userId).toBe("string");
    expect(typeof profile?.email).toBe("string");
    expect(typeof profile?.displayName).toBe("string");
    expect(profile).toEqual({
      userId: USER_ID,
      email: "ada@example.com",
      displayName: "Ada Lovelace",
      version: 1,
    });
  });

  it("returns the stored version, which PATCH /me needs", async () => {
    const { getUserProfile, seedUser, store } = setup();
    seedUser(USER_ID);
    const stored = store.users.get(USER_ID);
    if (stored === undefined) {
      throw new Error("test setup: user not seeded");
    }
    store.users.set(
      USER_ID,
      User.restore({
        id: stored.id,
        email: stored.email,
        displayName: stored.displayName,
        passwordHash: stored.passwordHash,
        securityStamp: stored.securityStamp,
        emailVerifiedAt: stored.emailVerifiedAt,
        failedLoginCount: stored.failedLoginCount,
        lockedUntil: stored.lockedUntil,
        lastLoginAt: stored.lastLoginAt,
        createdAt: stored.createdAt,
        version: 7,
      }),
    );

    const profile = await getUserProfile.execute({ userId: USER_ID });

    expect(profile?.version).toBe(7);
  });

  it("does not return any other user field", async () => {
    const { getUserProfile, seedUser } = setup();
    seedUser(USER_ID);

    const profile = await getUserProfile.execute({ userId: USER_ID });

    expect(Object.keys(profile ?? {}).sort()).toEqual(["displayName", "email", "userId", "version"]);
  });
});
