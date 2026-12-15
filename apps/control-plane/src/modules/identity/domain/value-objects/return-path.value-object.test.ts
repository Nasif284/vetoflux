import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ReturnPath } from "./return-path.value-object.ts";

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

describe("ReturnPath", () => {
  it("accepts a relative path with a query", () => {
    expect(ReturnPath.create("/w/ws_1/agents?tab=keys").value).toBe("/w/ws_1/agents?tab=keys");
  });

  it("accepts the root path", () => {
    expect(ReturnPath.create("/").value).toBe("/");
  });

  it("accepts a path of exactly 2048 characters", () => {
    const path = "/" + "a".repeat(2047);
    expect(ReturnPath.create(path).value).toBe(path);
  });

  it("rejects a path of 2049 characters", () => {
    expectRejected(() => ReturnPath.create("/" + "a".repeat(2048)), "returnTo");
  });

  it("rejects an absolute https URL", () => {
    expectRejected(() => ReturnPath.create("https://evil.com"), "returnTo");
  });

  it("rejects a protocol-relative URL", () => {
    expectRejected(() => ReturnPath.create("//evil.com"), "returnTo");
  });

  it("rejects a slash-backslash prefix", () => {
    expectRejected(() => ReturnPath.create("/\\evil.com"), "returnTo");
  });

  it("rejects a backslash anywhere in the path", () => {
    expectRejected(() => ReturnPath.create("/a\\b"), "returnTo");
  });

  it("rejects a javascript: URL", () => {
    expectRejected(() => ReturnPath.create("javascript:alert(1)"), "returnTo");
  });

  it("rejects a host without a leading slash", () => {
    expectRejected(() => ReturnPath.create("evil.com"), "returnTo");
  });

  it("rejects an empty string", () => {
    expectRejected(() => ReturnPath.create(""), "returnTo");
  });

  it.each([
    ["newline", "\n"],
    ["tab", "\t"],
    ["NUL", "\u0000"],
    ["carriage return", "\r"],
    ["DEL", "\u007f"],
  ])("rejects a path containing a %s control character", (_name, char) => {
    expectRejected(() => ReturnPath.create(`/a${char}b`), "returnTo");
  });
});
