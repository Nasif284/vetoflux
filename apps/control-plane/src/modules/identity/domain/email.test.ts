import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { Email } from "./email.ts";

function expectRejected(raw: string): DomainError {
  try {
    Email.create(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    const domainError = error as DomainError;
    expect(domainError.code).toBe("VF_VALIDATION_FAILED");
    return domainError;
  }
  throw new Error(`expected Email.create to reject ${JSON.stringify(raw)}`);
}

describe("Email", () => {
  describe("rejects", () => {
    it("rejects an empty string", () => {
      expectRejected("");
    });

    it("rejects only spaces because the value is empty after trimming", () => {
      expectRejected("     ");
    });

    it("rejects a value with no @", () => {
      expectRejected("user.example.com");
    });

    it("rejects two @ characters", () => {
      expectRejected("a@b@example.com");
    });

    it("rejects an empty local part", () => {
      expectRejected("@example.com");
    });

    it("rejects an empty domain", () => {
      expectRejected("user@");
    });

    it("rejects a space inside the address", () => {
      expectRejected("us er@example.com");
    });

    it("rejects a tab inside the address", () => {
      expectRejected("user\t@example.com");
    });

    it("rejects a NUL control character", () => {
      expectRejected("user\u0000@example.com");
    });

    it("rejects the DEL control character", () => {
      expectRejected("user\u007f@example.com");
    });

    it("rejects non-ASCII characters", () => {
      expectRejected("ü@example.com");
    });

    it("rejects 255 characters because the limit is 254", () => {
      const local = "a".repeat(255 - "@x.io".length);
      const raw = `${local}@x.io`;
      expect(raw).toHaveLength(255);
      expectRejected(raw);
    });

    it("rejects a value shorter than 3 characters", () => {
      expectRejected("a@");
    });

    it("never puts the raw input in the error message", () => {
      const raw = "secret-local part@example.com";
      const error = expectRejected(raw);
      expect(error.message).not.toContain(raw);
      expect(error.message).not.toContain("secret-local");
    });
  });

  describe("accepts", () => {
    it("accepts exactly 254 characters", () => {
      const local = "a".repeat(254 - "@x.io".length);
      const raw = `${local}@x.io`;
      expect(raw).toHaveLength(254);
      expect(Email.create(raw).value).toBe(raw);
    });

    it("accepts the shortest valid address, 3 characters", () => {
      expect(Email.create("a@b").value).toBe("a@b");
    });

    it("trims surrounding whitespace and keeps the original case", () => {
      expect(Email.create("  Ada@Example.com ").value).toBe("Ada@Example.com");
    });
  });

  describe("equals", () => {
    it("treats addresses that differ only in case as equal, like citext", () => {
      expect(Email.create("a@x.io").equals(Email.create("A@X.IO"))).toBe(true);
    });

    it("treats different addresses as not equal", () => {
      expect(Email.create("a@x.io").equals(Email.create("b@x.io"))).toBe(false);
    });
  });
});
