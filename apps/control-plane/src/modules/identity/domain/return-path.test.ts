import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ReturnPath } from "./return-path.ts";

function expectRejected(raw: string): void {
  try {
    ReturnPath.create(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_VALIDATION_FAILED");
    return;
  }
  throw new Error(`expected ReturnPath.create to reject ${JSON.stringify(raw)}`);
}

describe("ReturnPath", () => {
  describe("rejects", () => {
    it("rejects an empty string", () => {
      expectRejected("");
    });

    it("rejects //evil.com because it is a protocol-relative URL", () => {
      expectRejected("//evil.com");
    });

    it("rejects /\\evil.com because browsers treat the backslash as a slash", () => {
      expectRejected("/\\evil.com");
    });

    it("rejects \\evil.com because it does not start with /", () => {
      expectRejected("\\evil.com");
    });

    it("rejects https://evil.com because it is an absolute URL", () => {
      expectRejected("https://evil.com");
    });

    it("rejects javascript:alert(1) because it has a scheme", () => {
      expectRejected("javascript:alert(1)");
    });

    it("rejects evil.com because it does not start with /", () => {
      expectRejected("evil.com");
    });

    it("rejects /%2F%2Fevil.com because it decodes to //", () => {
      expectRejected("/%2F%2Fevil.com");
    });

    it("rejects /%2f/evil.com because a lowercase encoded slash decodes to //", () => {
      expectRejected("/%2f/evil.com");
    });

    it("rejects /%5Cevil.com because it decodes to a backslash", () => {
      expectRejected("/%5Cevil.com");
    });

    it("rejects a backslash anywhere in the path", () => {
      expectRejected("/safe/path\\more");
    });

    it("rejects a newline control character", () => {
      expectRejected("/a\nb");
    });

    it("rejects a NUL control character", () => {
      expectRejected("/a\u0000");
    });

    it("rejects a percent-encoded CRLF because it could split a header", () => {
      expectRejected("/%0d%0aSet-Cookie:x");
    });

    it("rejects malformed percent-encoding instead of crashing", () => {
      expectRejected("/%E0%A4%A");
    });

    it("rejects 513 characters because the limit is 512", () => {
      const raw = `/${"a".repeat(512)}`;
      expect(raw).toHaveLength(513);
      expectRejected(raw);
    });
  });

  describe("accepts", () => {
    it("accepts the root path /", () => {
      expect(ReturnPath.create("/").value).toBe("/");
    });

    it("accepts a workspace path with a query string", () => {
      const raw = "/workspaces/ws_1/agents?tab=keys";
      expect(ReturnPath.create(raw).value).toBe(raw);
    });

    it("accepts exactly 512 characters", () => {
      const raw = `/${"a".repeat(511)}`;
      expect(raw).toHaveLength(512);
      expect(ReturnPath.create(raw).value).toBe(raw);
    });
  });

  describe("default", () => {
    it("returns / as the default return path", () => {
      expect(ReturnPath.default().value).toBe("/");
    });
  });
});
