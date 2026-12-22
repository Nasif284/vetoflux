import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { User } from "../../../../identity/domain/entities/user.entity.ts";
import { DisplayName } from "../../../../identity/domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../../../identity/domain/value-objects/password-hash.value-object.ts";
import { GetUserProfileUseCase } from "../../../../identity/application/use-cases/get-user-profile.use-case.ts";
import { IdentityUserDirectory } from "./identity-user-directory.ts";

const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const OTHER_USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";

class FailingIdentityTransaction extends InMemoryIdentityTransaction {
  readonly failure: Error;

  constructor(store: InMemoryIdentityStore, failure: Error) {
    super(store);
    this.failure = failure;
  }

  override asUser<T>(): Promise<T> {
    return Promise.reject(this.failure);
  }
}

function seedUser(store: InMemoryIdentityStore, id: string): void {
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

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const directory = new IdentityUserDirectory({
    getUserProfile: new GetUserProfileUseCase({ transaction }),
  });
  return { store, transaction, directory };
}

describe("IdentityUserDirectory", () => {
  it("returns the profile of an existing user as value objects and a plain display name", async () => {
    const { store, directory } = setup();
    seedUser(store, USER_ID);

    const profile = await directory.profileOf(UserId.create(USER_ID));

    expect(profile?.userId).toBeInstanceOf(UserId);
    expect(profile?.userId.value).toBe(USER_ID);
    expect(profile?.email).toBeInstanceOf(EmailAddress);
    expect(profile?.email.value).toBe("ada@example.com");
    expect(profile?.displayName).toBe("Ada Lovelace");
    expect(profile?.version).toBe(1);
  });

  it("returns null when the user does not exist", async () => {
    const { store, directory } = setup();
    seedUser(store, OTHER_USER_ID);

    await expect(directory.profileOf(UserId.create(USER_ID))).resolves.toBeNull();
  });

  it("reads through identity as that same user", async () => {
    const { store, transaction, directory } = setup();
    seedUser(store, USER_ID);

    await directory.profileOf(UserId.create(USER_ID));

    expect(transaction.usersSeen.map((seen) => seen.value)).toEqual([USER_ID]);
  });

  it("rejects with the identity error instead of returning null when the transaction fails", async () => {
    const store = new InMemoryIdentityStore();
    seedUser(store, USER_ID);
    const failure = new Error("identity store unavailable");
    const directory = new IdentityUserDirectory({
      getUserProfile: new GetUserProfileUseCase({
        transaction: new FailingIdentityTransaction(store, failure),
      }),
    });

    await expect(directory.profileOf(UserId.create(USER_ID))).rejects.toBe(failure);
  });
});
