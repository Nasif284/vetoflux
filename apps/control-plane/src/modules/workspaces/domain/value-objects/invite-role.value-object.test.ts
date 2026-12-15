import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InviteRole } from "./invite-role.value-object.ts";
import { Role } from "./role.value-object.ts";
import { INVITE_ROLE_VALUES } from "../enums/invite-role.enum.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRejected(fn: () => unknown, field: string): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  const domainError = error as DomainError;
  expect(domainError.code).toBe("VF_VALIDATION_FAILED");
  expect(domainError.details?.map((d) => d.field)).toEqual([field]);
}

describe("InviteRole", () => {
  it("lists exactly the three roles an invite can grant", () => {
    expect([...INVITE_ROLE_VALUES]).toEqual(["admin", "approver", "viewer"]);
  });

  it("refuses owner, because an invite can never grant it", () => {
    expectRejected(() => InviteRole.create("owner"), "role");
  });

  it.each([
    ["a prototype key", "__proto__"],
    ["an empty string", ""],
    ["the wrong case", "Admin"],
  ])("rejects %s", (_label, raw) => {
    expectRejected(() => InviteRole.create(raw), "role");
  });

  it.each(["admin", "approver", "viewer"])("accepts %s", (name) => {
    expect(InviteRole.create(name).value).toBe(name);
  });

  it("converts to a Role with the same value", () => {
    const role = InviteRole.create("approver").toRole();
    expect(role).toBeInstanceOf(Role);
    expect(role.value).toBe("approver");
  });

  it("equals another InviteRole with the same value", () => {
    expect(InviteRole.create("admin").equals(InviteRole.create("admin"))).toBe(true);
  });

  it("does not equal a different InviteRole", () => {
    expect(InviteRole.create("admin").equals(InviteRole.create("viewer"))).toBe(false);
  });
});
