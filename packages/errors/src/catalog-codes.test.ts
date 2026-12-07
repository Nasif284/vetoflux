import { describe, it, expect } from "vitest";
import { ERROR_CODES, VetofluxError, type ErrorCode } from "./index.ts";

// Sign-in codes (spec s4-sign-in §3.4, §4.3, §15 answer 17). api.md does not say whether
// a retry can help, so retryable is null in the catalog and false on the wire.
const SIGN_IN_CODES: readonly { code: ErrorCode; httpStatus: number }[] = [
  { code: "VF_INVALID_CREDENTIALS", httpStatus: 401 },
  { code: "VF_REFRESH_REUSED", httpStatus: 401 },
  { code: "VF_TOKEN_INVALID", httpStatus: 400 },
  { code: "VF_ALREADY_VERIFIED", httpStatus: 409 },
  { code: "VF_INTERNAL_ERROR", httpStatus: 500 },
];

describe("sign-in error codes", () => {
  for (const { code, httpStatus } of SIGN_IN_CODES) {
    it(`${code} is in the catalog with http status ${String(httpStatus)} and retryable null`, () => {
      expect(Object.keys(ERROR_CODES)).toContain(code);
      expect(ERROR_CODES[code]).toMatchObject({
        code,
        httpStatus,
        jsonRpcCode: null,
        retryable: null,
      });
    });

    it(`a VetofluxError for ${code} serialises retryable: false`, () => {
      const err = new VetofluxError(code, "Failed", { requestId: "req_1" });

      expect(err.toJSON().retryable).toBe(false);
    });
  }

  it("VF_OAUTH_STATE_INVALID is not added yet (Part B)", () => {
    expect(Object.keys(ERROR_CODES)).not.toContain("VF_OAUTH_STATE_INVALID");
  });
});
