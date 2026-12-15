import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { Role } from "./role.value-object.ts";
import { ROLE_VALUES } from "../enums/role.enum.ts";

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

describe("Role", () => {
  it("lists exactly the four roles", () => {
    expect([...ROLE_VALUES]).toEqual(["owner", "admin", "approver", "viewer"]);
  });

  it.each(["owner", "admin", "approver", "viewer"])("accepts %s", (name) => {
    expect(Role.create(name).value).toBe(name);
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])(
    "rejects the object property name %s",
    (name) => {
      expectRejected(() => Role.create(name), "role");
    },
  );

  it("rejects an empty string", () => {
    expectRejected(() => Role.create(""), "role");
  });

  it.each(["Owner", "ADMIN"])("rejects the uppercase form %s", (name) => {
    expectRejected(() => Role.create(name), "role");
  });

  it("rejects an unknown role", () => {
    expectRejected(() => Role.create("superuser"), "role");
  });

  it("rejects a valid role with surrounding spaces", () => {
    expectRejected(() => Role.create(" owner "), "role");
  });

  it("equals another instance with the same value", () => {
    expect(Role.create("admin").equals(Role.create("admin"))).toBe(true);
  });

  it("does not equal an instance with a different value", () => {
    expect(Role.create("admin").equals(Role.create("viewer"))).toBe(false);
  });
});
