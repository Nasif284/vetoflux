import { describe, it, expect } from "vitest";
import { VetofluxError, isVetofluxError, ERROR_CODES } from "./index.ts";
import type { IErrorDetail } from "./index.ts";

describe("VetofluxError", () => {
  it("toJSON returns exactly code, message, rule_id, request_id, retryable", () => {
    const err = new VetofluxError("VF_POLICY_BLOCKED", "Blocked by rule", {
      requestId: "req_123",
      ruleId: "rule_abc",
    });

    const json = err.toJSON();

    expect(json).toStrictEqual({
      code: "VF_POLICY_BLOCKED",
      message: "Blocked by rule",
      rule_id: "rule_abc",
      request_id: "req_123",
      retryable: false,
    });
    expect(Object.keys(json).sort()).toStrictEqual([
      "code",
      "message",
      "request_id",
      "retryable",
      "rule_id",
    ]);
  });

  it("toJSON never includes the cause or the stack", () => {
    const secret = "sk-live-super-secret-token-9999";
    const cause = new Error(`upstream failed with key ${secret}`);
    const err = new VetofluxError("VF_DEPENDENCY_UNAVAILABLE", "Dependency down", {
      requestId: "req_456",
      cause,
    });

    const fromToJson = JSON.stringify(err.toJSON());
    const fromStringify = JSON.stringify(err);

    for (const text of [fromToJson, fromStringify]) {
      expect(text).not.toContain(secret);
      expect(text).not.toContain("cause");
      expect(text).not.toContain("stack");
    }
    expect(Object.keys(err.toJSON())).not.toContain("cause");
    expect(Object.keys(err.toJSON())).not.toContain("stack");
  });

  it("rule_id is null when not given", () => {
    const err = new VetofluxError("VF_NOT_FOUND", "Not found", { requestId: "req_1" });

    expect(err.ruleId).toBeNull();
    expect(err.toJSON().rule_id).toBeNull();
  });

  it("is an instance of Error with the right name", () => {
    const err = new VetofluxError("VF_NOT_FOUND", "Not found", { requestId: "req_1" });

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(VetofluxError);
    expect(err.name).toBe("VetofluxError");
  });

  it("keeps code, message and requestId on the instance", () => {
    const err = new VetofluxError("VF_FORBIDDEN", "Not allowed", { requestId: "req_9" });

    expect(err.code).toBe("VF_FORBIDDEN");
    expect(err.message).toBe("Not allowed");
    expect(err.requestId).toBe("req_9");
  });

  it("retryable defaults to true when the catalog says true", () => {
    expect(ERROR_CODES.VF_GATEWAY_UNAVAILABLE.retryable).toBe(true);

    const err = new VetofluxError("VF_GATEWAY_UNAVAILABLE", "Down", { requestId: "req_1" });

    expect(err.retryable).toBe(true);
  });

  it("VF_RATE_LIMITED and VF_APPROVAL_PENDING are retryable", () => {
    for (const code of ["VF_RATE_LIMITED", "VF_APPROVAL_PENDING"] as const) {
      expect(ERROR_CODES[code].retryable, code).toBe(true);
      expect(new VetofluxError(code, "Wait", { requestId: "req_1" }).retryable, code).toBe(true);
    }
  });

  it("retryable defaults to false when the catalog says null", () => {
    expect(ERROR_CODES.VF_NOT_FOUND.retryable).toBeNull();

    const err = new VetofluxError("VF_NOT_FOUND", "Not found", { requestId: "req_1" });

    expect(err.retryable).toBe(false);
  });

  it("an explicit retryable overrides the catalog default", () => {
    const err = new VetofluxError("VF_GATEWAY_UNAVAILABLE", "Down", {
      requestId: "req_1",
      retryable: false,
    });

    expect(err.retryable).toBe(false);
    expect(err.toJSON().retryable).toBe(false);
  });

  it("keeps the cause on the instance", () => {
    const cause = new Error("root cause");
    const err = new VetofluxError("VF_DEPENDENCY_UNAVAILABLE", "Dependency down", {
      requestId: "req_1",
      cause,
    });

    expect(err.cause).toBe(cause);
  });

  it("toJSON includes details with field and rule when given", () => {
    const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
      requestId: "req_1",
      details: [{ field: "email", rule: "isEmail" }],
    });

    expect(err.toJSON()).toStrictEqual({
      code: "VF_VALIDATION_FAILED",
      message: "Invalid input",
      rule_id: null,
      request_id: "req_1",
      retryable: false,
      details: [{ field: "email", rule: "isEmail" }],
    });
  });

  it("toJSON has no details key when none are given", () => {
    const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
      requestId: "req_1",
    });

    expect("details" in err.toJSON()).toBe(false);
    expect(err.details).toBeUndefined();
  });

  it("details in toJSON carry only field and rule", () => {
    const withValue = { field: "password", rule: "minLength", value: "hunter2-secret" };
    const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
      requestId: "req_1",
      details: [withValue],
    });

    expect(JSON.stringify(err)).not.toContain("hunter2-secret");
    expect(err.toJSON().details).toStrictEqual([{ field: "password", rule: "minLength" }]);
  });

  it("details keep line and column when both are given, also in toJSON", () => {
    const detail = { field: "rules.3.expression", rule: "syntax", line: 2, column: 7 };
    const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
      requestId: "req_1",
      details: [detail],
    });

    expect(err.details).toStrictEqual([detail]);
    expect(err.toJSON().details).toStrictEqual([detail]);
  });

  it.each([{ line: 2 }, { column: 7 }])(
    "details keep %o alone, with no key for the other, also in toJSON",
    (position) => {
      const detail = { field: "rules.3.expression", rule: "syntax", ...position };
      const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
        requestId: "req_1",
        details: [detail],
      });

      expect(err.details).toStrictEqual([detail]);
      expect(err.toJSON().details).toStrictEqual([detail]);
    },
  );

  it("details have no line or column key when neither is given, also in toJSON", () => {
    const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
      requestId: "req_1",
      details: [{ field: "email", rule: "isEmail" }],
    });

    expect(err.details).toStrictEqual([{ field: "email", rule: "isEmail" }]);
    expect(err.toJSON().details).toStrictEqual([{ field: "email", rule: "isEmail" }]);
  });

  it("details drop a submitted value given beside line and column, also in toJSON", () => {
    const expected = { field: "rules.3.expression", rule: "syntax", line: 2, column: 7 };
    const withValue = { ...expected, value: "hunter2-secret" };
    const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
      requestId: "req_1",
      details: [withValue],
    });

    expect(err.details).toStrictEqual([expected]);
    expect(err.toJSON().details).toStrictEqual([expected]);
    expect(JSON.stringify(err)).not.toContain("hunter2-secret");
  });

  it("changing the caller's array after construction does not change details", () => {
    const input: IErrorDetail[] = [{ field: "email", rule: "isEmail" }];
    const err = new VetofluxError("VF_VALIDATION_FAILED", "Invalid input", {
      requestId: "req_1",
      details: input,
    });

    input.push({ field: "name", rule: "isNotEmpty" });

    expect(err.toJSON().details).toHaveLength(1);
    expect(err.details).toHaveLength(1);
  });
});

describe("isVetofluxError", () => {
  it("isVetofluxError returns false for plain Error, strings and null", () => {
    const err = new VetofluxError("VF_NOT_FOUND", "Not found", { requestId: "req_1" });

    expect(isVetofluxError(err)).toBe(true);
    expect(isVetofluxError(new Error("plain"))).toBe(false);
    expect(isVetofluxError("VF_NOT_FOUND")).toBe(false);
    expect(isVetofluxError(null)).toBe(false);
    expect(isVetofluxError(undefined)).toBe(false);
    expect(isVetofluxError({ code: "VF_NOT_FOUND", message: "x" })).toBe(false);
  });
});
