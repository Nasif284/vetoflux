import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { InMemoryIdentityTransaction } from "../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { UpdateUserProfileUseCase } from "./update-user-profile.use-case.ts";

const USER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";

function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const useCase = new UpdateUserProfileUseCase({ transaction });
  const user = User.registerWithPassword({
    id: UserId.create(USER_ID),
    email: EmailAddress.create("Ada@Example.com"),
    displayName: DisplayName.create("Ada Lovelace"),
    passwordHash: PasswordHash.create("$argon2id$fake$seed"),
    securityStamp: "stamp-1",
    now: new Date("2026-12-08T10:00:00Z"),
  });
  store.users.set(USER_ID, user);

  function stored(): User {
    const found = store.users.get(USER_ID);
    if (found === undefined) {
      throw new Error("test setup: user missing");
    }
    return found;
  }

  return { store, transaction, useCase, stored };
}

async function failureOf(run: () => Promise<unknown>): Promise<DomainError> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected the call to fail");
}

describe("UpdateUserProfile", () => {
  it("fails with VF_VALIDATION_FAILED for an empty, over-100 or control-character name and writes nothing", async () => {
    const { useCase, stored, transaction } = setup();

    for (const displayName of ["   ", "a".repeat(101), "Ada\u0007Lovelace", "Ada\nLovelace"]) {
      const error = await failureOf(() =>
        useCase.execute({ userId: USER_ID, displayName, version: 1 }),
      );
      expect(error.code).toBe("VF_VALIDATION_FAILED");
      expect(error.details).toEqual([{ field: "displayName", rule: "display_name" }]);
    }

    expect(stored().displayName.value).toBe("Ada Lovelace");
    expect(stored().version).toBe(1);
    expect(transaction.usersSeen).toEqual([]);
  });

  it("fails with VF_VERSION_CONFLICT for a stale version and writes nothing", async () => {
    const { useCase, stored } = setup();

    for (const version of [0, 2, 99]) {
      const error = await failureOf(() =>
        useCase.execute({ userId: USER_ID, displayName: "Ada King", version }),
      );
      expect(error.code).toBe("VF_VERSION_CONFLICT");
    }

    expect(stored().displayName.value).toBe("Ada Lovelace");
    expect(stored().version).toBe(1);
  });

  it("fails with VF_UNAUTHENTICATED when the user is gone", async () => {
    const { useCase, store } = setup();
    store.users.delete(USER_ID);

    const error = await failureOf(() =>
      useCase.execute({ userId: USER_ID, displayName: "Ada King", version: 1 }),
    );

    expect(error.code).toBe("VF_UNAUTHENTICATED");
    expect(store.users.size).toBe(0);
  });

  it("same name: no write, same version", async () => {
    const { useCase, stored } = setup();
    const before = stored();

    const result = await useCase.execute({
      userId: USER_ID,
      displayName: "  Ada Lovelace ",
      version: 1,
    });

    expect(result).toEqual({
      userId: USER_ID,
      email: "Ada@Example.com",
      displayName: "Ada Lovelace",
      version: 1,
    });
    expect(stored()).toBe(before);
  });

  it("changes the name and returns the next version", async () => {
    const { useCase, stored, transaction } = setup();

    const result = await useCase.execute({ userId: USER_ID, displayName: "Ada King", version: 1 });

    expect(result).toEqual({
      userId: USER_ID,
      email: "Ada@Example.com",
      displayName: "Ada King",
      version: 2,
    });
    expect(stored().displayName.value).toBe("Ada King");
    expect(stored().version).toBe(2);
    expect(transaction.usersSeen.map((id) => id.value)).toEqual([USER_ID]);
  });
});
