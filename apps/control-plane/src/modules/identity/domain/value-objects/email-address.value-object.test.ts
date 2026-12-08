import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EmailAddress } from "./email-address.value-object.ts";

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

function emailOfLength(length: number): string {
  const suffix = "@x.io";
  return "a".repeat(length - suffix.length) + suffix;
}

describe("EmailAddress", () => {
  it("accepts a normal address and keeps its case", () => {
    expect(EmailAddress.create("Ada@Example.io").value).toBe("Ada@Example.io");
  });

  it("trims surrounding spaces", () => {
    expect(EmailAddress.create("  a@x.io  ").value).toBe("a@x.io");
  });

  it("accepts an address of exactly 254 characters", () => {
    expect(EmailAddress.create(emailOfLength(254)).value).toHaveLength(254);
  });

  it("equals another address that differs only in case", () => {
    expect(EmailAddress.create("A@X.io").equals(EmailAddress.create("a@x.io"))).toBe(true);
  });

  it("does not equal a different address", () => {
    expect(EmailAddress.create("a@x.io").equals(EmailAddress.create("b@x.io"))).toBe(false);
  });

  it("rejects an empty string", () => {
    expectRejected(() => EmailAddress.create(""), "email");
  });

  it("rejects a whitespace-only string", () => {
    expectRejected(() => EmailAddress.create("   "), "email");
  });

  it("rejects an address over 254 characters", () => {
    expectRejected(() => EmailAddress.create(emailOfLength(255)), "email");
  });

  it("rejects an address without an @", () => {
    expectRejected(() => EmailAddress.create("ax.io"), "email");
  });

  it("rejects an address with two @", () => {
    expectRejected(() => EmailAddress.create("a@b@x.io"), "email");
  });

  it("rejects an address with an empty local part", () => {
    expectRejected(() => EmailAddress.create("@x.io"), "email");
  });

  it("rejects an address with an empty domain part", () => {
    expectRejected(() => EmailAddress.create("a@"), "email");
  });

  it("rejects an address with a space inside", () => {
    expectRejected(() => EmailAddress.create("a b@x.io"), "email");
  });

  it.each([
    ["NUL", "\u0000"],
    ["newline", "\n"],
    ["tab", "\t"],
    ["unit separator", "\u001f"],
    ["DEL", "\u007f"],
  ])("rejects an address containing a %s control character", (_name, char) => {
    expectRejected(() => EmailAddress.create(`a${char}b@x.io`), "email");
  });

  it("does not put the submitted address in the error message or details", () => {
    const submitted = "secret person@x.io";
    const error = thrown(() => EmailAddress.create(submitted)) as DomainError;
    expect(error.message).not.toContain(submitted);
    expect(JSON.stringify(error.details)).not.toContain(submitted);
  });
});
