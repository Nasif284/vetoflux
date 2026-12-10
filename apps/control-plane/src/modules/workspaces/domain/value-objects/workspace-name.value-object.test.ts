import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { WorkspaceName } from "./workspace-name.value-object.ts";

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

describe("WorkspaceName", () => {
  it("rejects an empty string", () => {
    expectRejected(() => WorkspaceName.create(""), "name");
  });

  it("rejects a whitespace-only string", () => {
    expectRejected(() => WorkspaceName.create("   "), "name");
  });

  it("rejects a name longer than 100 characters", () => {
    expectRejected(() => WorkspaceName.create("a".repeat(101)), "name");
  });

  it("rejects 101 emoji", () => {
    expectRejected(() => WorkspaceName.create("😀".repeat(101)), "name");
  });

  it.each([
    ["a newline", "Acme\nProd"],
    ["a carriage return", "Acme\rProd"],
    ["a tab", "Acme\tProd"],
    ["a null character", "Acme\u0000Prod"],
    ["a delete character", "Acme\u007fProd"],
    ["a C1 control character", "Acme\u0085Prod"],
  ])("rejects a name containing %s", (_label, raw) => {
    expectRejected(() => WorkspaceName.create(raw), "name");
  });

  it("accepts a typical name", () => {
    expect(WorkspaceName.create("Acme Production").value).toBe("Acme Production");
  });

  it("accepts exactly 100 characters", () => {
    expect(WorkspaceName.create("a".repeat(100)).value).toBe("a".repeat(100));
  });

  it("counts an emoji as one character, so 100 emoji are accepted", () => {
    expect(WorkspaceName.create("😀".repeat(100)).value).toBe("😀".repeat(100));
  });

  it("stores the trimmed value", () => {
    expect(WorkspaceName.create("  Acme Production  ").value).toBe("Acme Production");
  });

  it("equals another WorkspaceName with the same trimmed value", () => {
    expect(WorkspaceName.create(" Acme ").equals(WorkspaceName.create("Acme"))).toBe(true);
  });

  it("does not equal a different WorkspaceName", () => {
    expect(WorkspaceName.create("Acme").equals(WorkspaceName.create("Beta"))).toBe(false);
  });
});
