import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { WorkspaceSlug } from "./workspace-slug.value-object.ts";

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

describe("WorkspaceSlug", () => {
  it.each([
    ["empty", ""],
    ["too short (2 characters)", "ab"],
    ["too long (41 characters)", "a".repeat(41)],
    ["upper case", "Acme-prod"],
    ["an underscore", "acme_prod"],
    ["an inner space", "acme prod"],
    ["a leading space", " acme-prod"],
    ["a trailing space", "acme-prod "],
    ["a trailing newline", "acme-prod\n"],
  ])("rejects a slug that is %s", (_label, raw) => {
    expectRejected(() => WorkspaceSlug.create(raw), "slug");
  });

  it.each([
    ["a typical slug", "acme-prod"],
    ["exactly 3 characters", "abc"],
    ["exactly 40 characters", "a".repeat(40)],
    ["digits only", "123"],
  ])("accepts %s", (_label, raw) => {
    expect(WorkspaceSlug.create(raw).value).toBe(raw);
  });

  it("equals another WorkspaceSlug with the same value", () => {
    expect(WorkspaceSlug.create("acme-prod").equals(WorkspaceSlug.create("acme-prod"))).toBe(true);
  });

  it("does not equal a different WorkspaceSlug", () => {
    expect(WorkspaceSlug.create("acme-prod").equals(WorkspaceSlug.create("acme-dev"))).toBe(false);
  });
});
