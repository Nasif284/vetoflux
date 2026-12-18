import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CheckAccountExistsUseCase } from "../../../../identity/application/use-cases/check-account-exists.use-case.ts";
import { User } from "../../../../identity/domain/entities/user.entity.ts";
import { DisplayName } from "../../../../identity/domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../../../identity/domain/value-objects/password-hash.value-object.ts";
import { IdentityAccountDirectory } from "./identity-account-directory.ts";

const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const lookup = transaction.lookups;
  const directory = new IdentityAccountDirectory({
    checkAccountExists: new CheckAccountExistsUseCase({ lookup }),
  });
  return { store, lookup, directory };
}

function seedUser(store: InMemoryIdentityStore, email: string): void {
  const id = UserId.create(USER_ID);
  store.users.set(
    id.value,
    User.registerWithPassword({
      id,
      email: EmailAddress.create(email),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: PasswordHash.create("$argon2id$fake$seed"),
      securityStamp: "stamp-1",
      now: new Date("2026-12-08T10:00:00Z"),
    }),
  );
}

describe("IdentityAccountDirectory", () => {
  it("is true when the email has an account, whatever its case", async () => {
    const { store, directory } = setup();
    seedUser(store, "ada@example.com");

    await expect(directory.exists(EmailAddress.create("ada@example.com"))).resolves.toBe(true);
    await expect(directory.exists(EmailAddress.create("ADA@Example.com"))).resolves.toBe(true);
  });

  it("is false when the email has no account", async () => {
    const { store, directory } = setup();
    seedUser(store, "ada@example.com");

    await expect(directory.exists(EmailAddress.create("grace@example.com"))).resolves.toBe(false);
  });

  it("rejects with the identity error instead of answering false when the lookup fails", async () => {
    const { lookup, directory } = setup();
    const failure = new Error("identity store unavailable");
    lookup.findUserIdByEmail = () => Promise.reject(failure);

    await expect(directory.exists(EmailAddress.create("ada@example.com"))).rejects.toBe(failure);
  });
});
