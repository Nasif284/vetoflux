import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AuthHeaderName } from "./auth-header-name.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(raw: string, rule: string): void {
  const error = thrown(() => AuthHeaderName.create(raw));
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
  expect(error.details).toEqual([{ field: "authHeaderName", rule }]);
}

describe("AuthHeaderName", () => {
  it("AuthHeaderName refuses non-token characters, host, cookie, content-length, transfer-encoding and x-vetoflux- names in any case", () => {
    expectRefused("X Api Key", ErrorRules.PATTERN);
    expectRefused("X-Api:Key", ErrorRules.PATTERN);
    expectRefused("X-Api\r\nKey", ErrorRules.PATTERN);
    expectRefused("Clé", ErrorRules.PATTERN);
    expectRefused("host", ErrorRules.FORBIDDEN_HEADER);
    expectRefused("HOST", ErrorRules.FORBIDDEN_HEADER);
    expectRefused("Cookie", ErrorRules.FORBIDDEN_HEADER);
    expectRefused("COOKIE", ErrorRules.FORBIDDEN_HEADER);
    expectRefused("Content-Length", ErrorRules.FORBIDDEN_HEADER);
    expectRefused("TRANSFER-ENCODING", ErrorRules.FORBIDDEN_HEADER);
    expectRefused("x-vetoflux-agent", ErrorRules.FORBIDDEN_HEADER);
    expectRefused("X-VetoFlux-Anything", ErrorRules.FORBIDDEN_HEADER);
  });

  it.each([
    "connection",
    "upgrade",
    "te",
    "trailer",
    "proxy-authorization",
    "Mcp-Session-Id",
    "X-VF-Key",
    "x-vf-anything",
    "Keep-Alive",
    "Proxy-Connection",
    "Expect",
    "Content-Type",
    "Content-Encoding",
    "Mcp-Protocol-Version",
    "Forwarded",
    "X-Forwarded-For",
    "X-Forwarded-Host",
    "X-Forwarded-Proto",
    "X-Real-IP",
    "Accept",
    "Accept-Encoding",
    "User-Agent",
  ])("AuthHeaderName refuses the forbidden header %s", (raw) => {
    expectRefused(raw, ErrorRules.FORBIDDEN_HEADER);
  });

  it("AuthHeaderName refuses an empty name", () => {
    expectRefused("", ErrorRules.LENGTH);
  });

  it("AuthHeaderName refuses a name over 64 characters", () => {
    expectRefused("a".repeat(65), ErrorRules.LENGTH);
  });

  it("AuthHeaderName accepts 64 characters", () => {
    expect(AuthHeaderName.create("a".repeat(64)).value).toBe("a".repeat(64));
  });

  it.each(["X-Api-Key", "api-key", "Authorization"])(
    "AuthHeaderName accepts %s as given",
    (raw) => {
      expect(AuthHeaderName.create(raw).value).toBe(raw);
    },
  );
});
