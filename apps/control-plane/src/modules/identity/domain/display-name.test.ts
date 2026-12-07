import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { DisplayName } from "./display-name.ts";

function expectRejected(raw: string): void {
  try {
    DisplayName.create(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_VALIDATION_FAILED");
    return;
  }
  throw new Error(`expected DisplayName.create to reject ${JSON.stringify(raw)}`);
}

describe("DisplayName", () => {
  describe("rejects", () => {
    it("rejects an empty string", () => {
      expectRejected("");
    });

    it("rejects whitespace only because it is empty after trimming", () => {
      expectRejected("   \t ");
    });

    it("rejects 101 characters because the maximum is 100", () => {
      expectRejected("a".repeat(101));
    });

    it("rejects 101 emoji, counting code points", () => {
      expectRejected("😀".repeat(101));
    });

    it("rejects a newline inside the name", () => {
      expectRejected("Ada\nLovelace");
    });

    it("rejects a NUL control character", () => {
      expectRejected("Ada\u0000");
    });

    it("rejects the DEL control character", () => {
      expectRejected("Ada\u007f");
    });

    it("rejects a lone surrogate because it is not valid Unicode text", () => {
      expectRejected("Ada\uDC00");
    });
  });

  describe("accepts", () => {
    it("accepts exactly 100 characters", () => {
      expect(DisplayName.create("a".repeat(100)).value).toBe("a".repeat(100));
    });

    it("accepts 100 emoji because each is one code point", () => {
      const raw = "😀".repeat(100);
      expect(DisplayName.create(raw).value).toBe(raw);
    });

    it("accepts a single character", () => {
      expect(DisplayName.create("A").value).toBe("A");
    });

    it("accepts a non-ASCII name", () => {
      expect(DisplayName.create("Zoë Ångström").value).toBe("Zoë Ångström");
    });

    it("trims surrounding whitespace", () => {
      expect(DisplayName.create("  Ada Lovelace \t").value).toBe("Ada Lovelace");
    });

    it("accepts 100 characters followed by trailing spaces because the limit applies after trim", () => {
      expect(DisplayName.create(`${"a".repeat(100)}   `).value).toBe("a".repeat(100));
    });
  });
});
