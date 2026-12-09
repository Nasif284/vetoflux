import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ActionTokenPurpose } from "./action-token-purpose.value-object.ts";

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

describe("ActionTokenPurpose", () => {
  it("rejects email_verify, which is no longer a purpose", () => {
    expectRejected(() => ActionTokenPurpose.create("email_verify"), "purpose");
  });

  it("accepts password_reset", () => {
    expect(ActionTokenPurpose.create("password_reset").value).toBe("password_reset");
  });

  it("rejects a different case of a valid purpose", () => {
    expectRejected(() => ActionTokenPurpose.create("PASSWORD_RESET"), "purpose");
  });

  it("rejects an empty string", () => {
    expectRejected(() => ActionTokenPurpose.create(""), "purpose");
  });

  it("rejects an unknown purpose", () => {
    expectRejected(() => ActionTokenPurpose.create("admin"), "purpose");
  });

  it("rejects a valid purpose with surrounding spaces", () => {
    expectRejected(() => ActionTokenPurpose.create(" password_reset "), "purpose");
  });

  it("equals is true for two purposes created from the same value", () => {
    const first = ActionTokenPurpose.create("password_reset");
    const second = ActionTokenPurpose.create("password_reset");

    expect(first.equals(second)).toBe(true);
  });
});
