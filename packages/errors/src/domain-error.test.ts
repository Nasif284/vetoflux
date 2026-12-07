import { describe, it, expect } from "vitest";
import {
  DomainError,
  VetofluxError,
  isDomainError,
  isVetofluxError,
  toVetofluxError,
  ERROR_CODES,
} from "./index.ts";

describe("DomainError", () => {
  it("keeps code, message and cause, and has the right name", () => {
    const cause = new Error("root cause");
    const err = new DomainError("VF_INVALID_CREDENTIALS", "Wrong email or password", { cause });

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.name).toBe("DomainError");
    expect(err.code).toBe("VF_INVALID_CREDENTIALS");
    expect(err.message).toBe("Wrong email or password");
    expect(err.cause).toBe(cause);
  });

  it("has no cause when none is given", () => {
    const err = new DomainError("VF_NOT_FOUND", "Not found");

    expect(err.cause).toBeUndefined();
  });

  it("carries no request ID", () => {
    const err = new DomainError("VF_NOT_FOUND", "Not found");

    expect(err).not.toHaveProperty("requestId");
  });

  it("JSON.stringify of a DomainError never includes the cause or the stack", () => {
    const fakeSecret = "sk-live-super-secret-token-9999";
    const cause = new Error(`upstream failed with key ${fakeSecret}`);
    const err = new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Dependency down", { cause });

    const text = JSON.stringify(err);

    expect(text).not.toContain(fakeSecret);
    expect(text).not.toContain("cause");
    expect(text).not.toContain("stack");
  });
});

describe("isDomainError", () => {
  it("returns false for plain Error, VetofluxError, strings, null and plain objects", () => {
    const err = new DomainError("VF_NOT_FOUND", "Not found");

    expect(isDomainError(err)).toBe(true);
    expect(isDomainError(new Error("plain"))).toBe(false);
    expect(
      isDomainError(new VetofluxError("VF_NOT_FOUND", "Not found", { requestId: "req_1" })),
    ).toBe(false);
    expect(isDomainError("VF_NOT_FOUND")).toBe(false);
    expect(isDomainError(null)).toBe(false);
    expect(isDomainError(undefined)).toBe(false);
    expect(isDomainError({ code: "VF_NOT_FOUND", message: "x" })).toBe(false);
  });

  it("a DomainError is not a VetofluxError", () => {
    const err = new DomainError("VF_NOT_FOUND", "Not found");

    expect(isVetofluxError(err)).toBe(false);
  });
});

describe("toVetofluxError", () => {
  it("keeps code and message and uses the given request ID", () => {
    const domain = new DomainError("VF_FORBIDDEN", "Not allowed");

    const result = toVetofluxError(domain, "req_77");

    expect(result).toBeInstanceOf(VetofluxError);
    expect(result.code).toBe("VF_FORBIDDEN");
    expect(result.message).toBe("Not allowed");
    expect(result.requestId).toBe("req_77");
    expect(result.ruleId).toBeNull();
  });

  it("takes retryable from the catalog", () => {
    expect(ERROR_CODES.VF_GATEWAY_UNAVAILABLE.retryable).toBe(true);

    const retryable = toVetofluxError(new DomainError("VF_GATEWAY_UNAVAILABLE", "Down"), "req_1");
    const notRetryable = toVetofluxError(new DomainError("VF_NOT_FOUND", "Not found"), "req_1");

    expect(retryable.retryable).toBe(true);
    expect(notRetryable.retryable).toBe(false);
  });

  it("keeps the original DomainError as the cause so logs keep the chain", () => {
    const domain = new DomainError("VF_NOT_FOUND", "Not found", { cause: new Error("db") });

    const result = toVetofluxError(domain, "req_1");

    expect(result.cause).toBe(domain);
  });

  it("the converted VetofluxError's JSON never includes the DomainError's cause", () => {
    const fakeSecret = "sk-live-super-secret-token-9999";
    const domain = new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Dependency down", {
      cause: new Error(`upstream failed with key ${fakeSecret}`),
    });

    const result = toVetofluxError(domain, "req_1");

    for (const text of [JSON.stringify(result), JSON.stringify(result.toJSON())]) {
      expect(text).not.toContain(fakeSecret);
      expect(text).not.toContain("cause");
      expect(text).not.toContain("stack");
    }
  });
});
