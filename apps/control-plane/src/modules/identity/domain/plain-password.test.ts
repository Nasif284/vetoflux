import { inspect } from "node:util";
import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { PlainPassword } from "./plain-password.ts";

function expectRejected(raw: string): DomainError {
  try {
    PlainPassword.create(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    const domainError = error as DomainError;
    expect(domainError.code).toBe("VF_VALIDATION_FAILED");
    return domainError;
  }
  throw new Error("expected PlainPassword.create to reject");
}

describe("PlainPassword", () => {
  describe("rejects", () => {
    it("rejects 11 characters because the minimum is 12", () => {
      expectRejected("a".repeat(11));
    });

    it("rejects 129 characters because the maximum is 128", () => {
      expectRejected("a".repeat(129));
    });

    it("rejects an empty string", () => {
      expectRejected("");
    });

    it("rejects 11 emoji because length counts code points, not UTF-16 units", () => {
      const raw = "😀".repeat(11);
      expect(raw.length).toBe(22); // would pass a naive .length >= 12 check
      expectRejected(raw);
    });

    it("rejects a lone surrogate because it would turn into U+FFFD when encoded for hashing", () => {
      // "\uD800" alone is not valid Unicode; two different passwords could hash the same.
      expectRejected(`${"a".repeat(12)}\uD800`);
    });

    it("never puts the raw password in the error message", () => {
      const raw = "short-pw-1!";
      const error = expectRejected(raw);
      expect(error.message).not.toContain(raw);
      expect(error.message).not.toContain("short-pw");
    });

    it("never puts a too-long password in the error message", () => {
      const raw = "Zq9!".repeat(33);
      const error = expectRejected(raw);
      expect(error.message).not.toContain("Zq9!");
    });
  });

  describe("accepts", () => {
    it("accepts 12 characters", () => {
      expect(PlainPassword.create("a".repeat(12)).value).toBe("a".repeat(12));
    });

    it("accepts 128 characters", () => {
      expect(PlainPassword.create("a".repeat(128)).value).toBe("a".repeat(128));
    });

    it("accepts 12 emoji because each is one code point", () => {
      const raw = "😀".repeat(12);
      expect(PlainPassword.create(raw).value).toBe(raw);
    });

    it("does not trim, so spaces count as characters and are kept", () => {
      const raw = "  padded pw  ";
      expect(PlainPassword.create(raw).value).toBe(raw);
    });

    it("accepts 12 spaces because passwords are not trimmed", () => {
      expect(PlainPassword.create(" ".repeat(12)).value).toBe(" ".repeat(12));
    });
  });

  describe("NFKC normalisation", () => {
    it("normalises the ligature U+FB01 to fi in value", () => {
      const withLigature = PlainPassword.create("ﬁsh-and-chips");
      const plain = PlainPassword.create("fish-and-chips");
      expect(withLigature.value).toBe(plain.value);
      expect(withLigature.value).toBe("fish-and-chips");
    });

    it("counts length after normalisation, so 6 ligatures (12 after NFKC) are accepted", () => {
      const raw = "ﬁ".repeat(6);
      expect(Array.from(raw)).toHaveLength(6); // 6 code points before NFKC
      expect(PlainPassword.create(raw).value).toBe("fi".repeat(6));
    });

    it("rejects 65 ligatures because they are 130 code points after NFKC", () => {
      // 65 ligatures = 65 raw code points, 130 after normalisation.
      expectRejected("ﬁ".repeat(65));
    });
  });

  describe("redaction", () => {
    const password = "correct horse battery staple";
    const p = PlainPassword.create(password);

    it("renders as [redacted] through String()", () => {
      expect(String(p)).toBe("[redacted]");
    });

    it("renders as [redacted] in a template string", () => {
      // The point of this test is to put the password in a template string, as a log line would.
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions
      expect(`${p}`).toBe("[redacted]");
    });

    it("renders as [redacted] in JSON.stringify and never shows the password", () => {
      const json = JSON.stringify({ p });
      expect(json).toContain("[redacted]");
      expect(json).not.toContain(password);
    });

    it("renders as [redacted] in util.inspect and never shows the password", () => {
      const shown = inspect(p);
      expect(shown).toContain("[redacted]");
      expect(shown).not.toContain(password);
      expect(inspect({ nested: { p } }, { depth: 5 })).not.toContain(password);
    });
  });
});
