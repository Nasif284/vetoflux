import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakePasswordHasher } from "../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { CheckAccountExistsUseCase } from "./check-account-exists.use-case.ts";

const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55");
const T0 = new Date("2026-12-18T10:00:00Z");

class CountingLookup extends InMemoryIdentityLookupRepository {
  emailLookups = 0;

  override findUserIdByEmail(email: EmailAddress) {
    this.emailLookups += 1;
    return super.findUserIdByEmail(email);
  }
}

function setup() {
  const store = new InMemoryIdentityStore();
  const lookup = new CountingLookup(store);
  const passwords = new FakePasswordHasher();
  const useCase = new CheckAccountExistsUseCase({ lookup });

  function addUser(email: string): void {
    const user = User.registerWithPassword({
      id: USER_ID,
      email: EmailAddress.create(email),
      displayName: DisplayName.create("Person"),
      passwordHash: passwords.seed("correct horse battery"),
      securityStamp: "stamp-1",
      now: T0,
    });
    store.users.set(USER_ID.value, user);
  }

  return { useCase, lookup, addUser };
}

describe("CheckAccountExistsUseCase", () => {
  it("rejects a malformed email", async () => {
    const { useCase, lookup } = setup();

    const error = await useCase.execute({ email: "not-an-email" }).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(lookup.emailLookups).toBe(0);
  });

  it("answers true and false, ignoring letter case", async () => {
    const { useCase, addUser } = setup();
    addUser("Person@Example.com");

    await expect(useCase.execute({ email: "person@example.COM" })).resolves.toEqual({
      exists: true,
    });
    await expect(useCase.execute({ email: "other@example.com" })).resolves.toEqual({
      exists: false,
    });
  });
});
