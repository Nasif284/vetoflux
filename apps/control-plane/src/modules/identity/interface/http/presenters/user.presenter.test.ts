import { describe, expect, it } from "vitest";
import { User } from "../../../domain/entities/user.entity.ts";
import { DisplayName } from "../../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import { toPublicUserId, toUserResponse } from "./user.presenter.ts";

const NOW = new Date("2026-12-08T10:00:00Z");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99");

function aVerifiedUser(): User {
  return User.registerWithPassword({
    id: USER_ID,
    email: EmailAddress.create("ada@example.com"),
    displayName: DisplayName.create("Ada Lovelace"),
    passwordHash: PasswordHash.create("$argon2id$fake$stored-hash"),
    securityStamp: "stamp-1",
    now: NOW,
  });
}

// A stored row can still have no verification time until the column becomes NOT NULL.
function anUnverifiedUser(): User {
  return User.restore({
    id: USER_ID,
    email: EmailAddress.create("ada@example.com"),
    displayName: DisplayName.create("Ada Lovelace"),
    passwordHash: PasswordHash.create("$argon2id$fake$stored-hash"),
    securityStamp: "stamp-1",
    emailVerifiedAt: null,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: NOW,
    version: 1,
  });
}

describe("toPublicUserId", () => {
  it("gives usr_ plus the 32 lowercase hex digits of the UUID, without dashes", () => {
    const id = UserId.create("0193A0C9-02D1-7C3A-9F1E-2B4D5C6A7E8F");

    expect(toPublicUserId(id)).toBe("usr_0193a0c902d17c3a9f1e2b4d5c6a7e8f");
  });
});

describe("toUserResponse", () => {
  it("maps an unverified user with email_verified_at null", () => {
    expect(toUserResponse(anUnverifiedUser())).toEqual({
      id: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f99",
      email: "ada@example.com",
      display_name: "Ada Lovelace",
      email_verified_at: null,
    });
  });

  it("gives email_verified_at as an ISO 8601 string for a verified user", () => {
    const user = aVerifiedUser();

    expect(toUserResponse(user).email_verified_at).toBe("2026-12-08T10:00:00.000Z");
  });

  it("exposes only id, email, display_name and email_verified_at", () => {
    const response = toUserResponse(anUnverifiedUser());

    expect(Object.keys(response).sort()).toEqual([
      "display_name",
      "email",
      "email_verified_at",
      "id",
    ]);
    const text = JSON.stringify(response);
    expect(text).not.toContain("argon2");
    expect(text).not.toContain("stamp-1");
  });
});
