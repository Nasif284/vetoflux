import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { WorkspaceId } from "./workspace-id.value-object.ts";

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

const V4 = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
const V7 = "01890a5d-ac96-774b-bcce-b302099a8057";

describe("WorkspaceId", () => {
  it("rejects an empty string", () => {
    expectRejected(() => WorkspaceId.create(""), "workspace_id");
  });

  it("rejects a string that is not a UUID", () => {
    expectRejected(() => WorkspaceId.create("not-a-uuid"), "workspace_id");
  });

  it("rejects a UUID with surrounding spaces", () => {
    expectRejected(() => WorkspaceId.create(` ${V4} `), "workspace_id");
  });

  it("rejects the nil UUID", () => {
    expectRejected(
      () => WorkspaceId.create("00000000-0000-0000-0000-000000000000"),
      "workspace_id",
    );
  });

  it("rejects a UUID with a non RFC 9562 variant", () => {
    expectRejected(
      () => WorkspaceId.create("3f2b8c1e-5d4a-4e6f-1a7b-1c2d3e4f5a6b"),
      "workspace_id",
    );
  });

  it("accepts a version 4 UUID", () => {
    expect(WorkspaceId.create(V4).value).toBe(V4);
  });

  it("accepts a version 7 UUID", () => {
    expect(WorkspaceId.create(V7).value).toBe(V7);
  });

  it("stores the value in lowercase", () => {
    expect(WorkspaceId.create(V4.toUpperCase()).value).toBe(V4);
  });

  it("equals another WorkspaceId built from the same UUID in a different case", () => {
    expect(WorkspaceId.create(V4).equals(WorkspaceId.create(V4.toUpperCase()))).toBe(true);
  });

  it("does not equal a different WorkspaceId", () => {
    expect(WorkspaceId.create(V4).equals(WorkspaceId.create(V7))).toBe(false);
  });
});
