import { inspect } from "node:util";
import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  PLAIN_PASSWORD_MAX_LENGTH,
  PLAIN_PASSWORD_MIN_LENGTH,
  PlainPassword,
} from "./plain-password.value-object.ts";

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

describe("PlainPassword", () => {
  it("exports the length limits 12 and 128", () => {
    expect(PLAIN_PASSWORD_MIN_LENGTH).toBe(12);
    expect(PLAIN_PASSWORD_MAX_LENGTH).toBe(128);
  });

  it("rejects 11 characters", () => {
    expectRejected(() => PlainPassword.create("a".repeat(11)), "password");
  });

  it("accepts 12 characters", () => {
    expect(PlainPassword.create("a".repeat(12)).reveal()).toBe("a".repeat(12));
  });

  it("accepts 128 characters", () => {
    expect(PlainPassword.create("a".repeat(128)).reveal()).toBe("a".repeat(128));
  });

  it("rejects 129 characters", () => {
    expectRejected(() => PlainPassword.create("a".repeat(129)), "password");
  });

  it("rejects an empty string", () => {
    expectRejected(() => PlainPassword.create(""), "password");
  });

  it("counts a 12 emoji password as 12 code points", () => {
    expect(PlainPassword.create("😀".repeat(12)).reveal()).toBe("😀".repeat(12));
  });

  it("accepts 128 emoji", () => {
    expect(PlainPassword.create("😀".repeat(128)).reveal()).toBe("😀".repeat(128));
  });

  it("rejects 11 emoji", () => {
    expectRejected(() => PlainPassword.create("😀".repeat(11)), "password");
  });

  it("rejects 129 emoji", () => {
    expectRejected(() => PlainPassword.create("😀".repeat(129)), "password");
  });

  it("does not trim the password", () => {
    const raw = "  spaced out pw  ";
    expect(PlainPassword.create(raw).reveal()).toBe(raw);
  });

  it("counts surrounding spaces toward the minimum length", () => {
    expect(PlainPassword.create(" ".repeat(12)).reveal()).toBe(" ".repeat(12));
  });

  describe("secrecy", () => {
    const secret = "correct-horse-battery";
    const password = PlainPassword.create(secret);

    it("returns the raw value only through reveal()", () => {
      expect(password.reveal()).toBe(secret);
    });

    it("redacts toString()", () => {
      expect(password.toString()).toBe("[redacted]");
    });

    it("redacts toJSON()", () => {
      expect(password.toJSON()).toBe("[redacted]");
    });

    it("does not leak through String()", () => {
      expect(String(password)).not.toContain(secret);
    });

    it("does not leak through a template literal", () => {
      // A template literal is exactly the leak path under test, so the lint rule against it is off here.
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions
      expect(`${password}`).not.toContain(secret);
    });

    it("does not leak through JSON.stringify of an object holding it", () => {
      expect(JSON.stringify({ password })).not.toContain(secret);
    });

    it("does not leak through util.inspect", () => {
      expect(inspect(password)).not.toContain(secret);
      expect(inspect(password, { showHidden: true })).not.toContain(secret);
    });

    it("does not put the submitted password in the error message or details", () => {
      const submitted = "short-pw";
      const error = thrown(() => PlainPassword.create(submitted)) as DomainError;
      expect(error.message).not.toContain(submitted);
      expect(JSON.stringify(error.details)).not.toContain(submitted);
    });
  });
});
