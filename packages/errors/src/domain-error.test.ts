import { describe, it, expect } from "vitest";
import { DomainError, isDomainError, VetofluxError } from "./index.ts";
import type { IErrorDetail } from "./index.ts";

describe("isDomainError", () => {
  it("isDomainError returns false for VetofluxError, plain Error and look-alike objects", () => {
    const domainError = new DomainError("VF_NOT_FOUND", "Not found");

    expect(isDomainError(domainError)).toBe(true);
    expect(
      isDomainError(new VetofluxError("VF_NOT_FOUND", "Not found", { requestId: "req_1" })),
    ).toBe(false);
    expect(isDomainError(new Error("plain"))).toBe(false);
    expect(isDomainError({ code: "VF_NOT_FOUND", message: "x" })).toBe(false);
    expect(isDomainError("VF_NOT_FOUND")).toBe(false);
    expect(isDomainError(null)).toBe(false);
    expect(isDomainError(undefined)).toBe(false);
  });
});

describe("DomainError", () => {
  it("JSON.stringify never includes the cause or the stack", () => {
    const secret = "sk-live-super-secret-token-9999";
    const cause = new Error(`upstream failed with key ${secret}`);
    const err = new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Dependency down", { cause });

    const text = JSON.stringify(err);

    expect(text).not.toContain(secret);
    expect(text).not.toContain("cause");
    expect(text).not.toContain("stack");
  });

  it("details keep only field and rule", () => {
    const withValue = { field: "password", rule: "minLength", value: "hunter2-secret" };
    const err = new DomainError("VF_VALIDATION_FAILED", "Invalid input", {
      details: [withValue],
    });

    expect(err.details).toStrictEqual([{ field: "password", rule: "minLength" }]);
    expect(JSON.stringify(err)).not.toContain("hunter2-secret");
  });

  it("details keep line and column when both are given", () => {
    const err = new DomainError("VF_VALIDATION_FAILED", "Invalid input", {
      details: [{ field: "rules.3.expression", rule: "syntax", line: 2, column: 7 }],
    });

    expect(err.details).toStrictEqual([
      { field: "rules.3.expression", rule: "syntax", line: 2, column: 7 },
    ]);
  });

  it.each([{ line: 2 }, { column: 7 }])(
    "details keep %o alone, with no key for the other",
    (position) => {
      const err = new DomainError("VF_VALIDATION_FAILED", "Invalid input", {
        details: [{ field: "rules.3.expression", rule: "syntax", ...position }],
      });

      expect(err.details).toStrictEqual([
        { field: "rules.3.expression", rule: "syntax", ...position },
      ]);
    },
  );

  it("details have no line or column key when neither is given", () => {
    const err = new DomainError("VF_VALIDATION_FAILED", "Invalid input", {
      details: [{ field: "email", rule: "isEmail" }],
    });

    expect(err.details).toStrictEqual([{ field: "email", rule: "isEmail" }]);
  });

  it("details drop a submitted value given beside line and column", () => {
    const withValue = {
      field: "rules.3.expression",
      rule: "syntax",
      line: 2,
      column: 7,
      value: "hunter2-secret",
    };
    const err = new DomainError("VF_VALIDATION_FAILED", "Invalid input", {
      details: [withValue],
    });

    expect(err.details).toStrictEqual([
      { field: "rules.3.expression", rule: "syntax", line: 2, column: 7 },
    ]);
    expect(JSON.stringify(err)).not.toContain("hunter2-secret");
  });

  it("changing the caller's array after construction does not change details", () => {
    const input: IErrorDetail[] = [{ field: "email", rule: "isEmail" }];
    const err = new DomainError("VF_VALIDATION_FAILED", "Invalid input", { details: input });

    input.push({ field: "name", rule: "isNotEmpty" });

    expect(err.details).toHaveLength(1);
  });

  it("keeps code, message and details on the instance and is an Error named DomainError", () => {
    const err = new DomainError("VF_VALIDATION_FAILED", "Invalid input", {
      details: [{ field: "email", rule: "isEmail" }],
    });

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.name).toBe("DomainError");
    expect(err.code).toBe("VF_VALIDATION_FAILED");
    expect(err.message).toBe("Invalid input");
    expect(err.details).toStrictEqual([{ field: "email", rule: "isEmail" }]);
  });

  it("has no request ID", () => {
    const err = new DomainError("VF_NOT_FOUND", "Not found");

    expect("requestId" in err).toBe(false);
  });

  it("details is undefined when none are given", () => {
    const err = new DomainError("VF_NOT_FOUND", "Not found");

    expect(err.details).toBeUndefined();
  });

  it("keeps the cause on the instance", () => {
    const cause = new Error("root cause");
    const err = new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Dependency down", { cause });

    expect(err.cause).toBe(cause);
  });

  it("keeps a positive whole retryAfterSeconds and drops any other value", () => {
    const limited = new DomainError("VF_RATE_LIMITED", "Too many requests", {
      retryAfterSeconds: 120,
    });
    expect(limited.retryAfterSeconds).toBe(120);
    expect(
      new DomainError("VF_RATE_LIMITED", "Too many requests").retryAfterSeconds,
    ).toBeUndefined();
    for (const invalid of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const err = new DomainError("VF_RATE_LIMITED", "Too many requests", {
        retryAfterSeconds: invalid,
      });
      expect(err.retryAfterSeconds).toBeUndefined();
    }
  });

  it("keeps a retryable flag of its own, and has none by default", () => {
    const error = new DomainError("VF_NOT_FOUND", "Gone", { retryable: false });

    expect(error.retryable).toBe(false);
    expect(new DomainError("VF_NOT_FOUND", "Gone").retryable).toBeUndefined();
  });
});
