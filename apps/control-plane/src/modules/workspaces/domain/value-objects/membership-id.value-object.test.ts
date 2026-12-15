import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { MembershipId } from "./membership-id.value-object.ts";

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

describe("MembershipId", () => {
  it("rejects an empty string", () => {
    expectRejected(() => MembershipId.create(""), "membership_id");
  });

  it("rejects a string that is not a UUID", () => {
    expectRejected(() => MembershipId.create("not-a-uuid"), "membership_id");
  });

  it("rejects a UUID with surrounding spaces", () => {
    expectRejected(() => MembershipId.create(` ${V4} `), "membership_id");
  });

  it("rejects the nil UUID", () => {
    expectRejected(
      () => MembershipId.create("00000000-0000-0000-0000-000000000000"),
      "membership_id",
    );
  });

  it("rejects a UUID with a non RFC 9562 variant", () => {
    expectRejected(
      () => MembershipId.create("3f2b8c1e-5d4a-4e6f-1a7b-1c2d3e4f5a6b"),
      "membership_id",
    );
  });

  it("accepts a version 4 UUID", () => {
    expect(MembershipId.create(V4).value).toBe(V4);
  });

  it("accepts a version 7 UUID", () => {
    expect(MembershipId.create(V7).value).toBe(V7);
  });

  it("stores the value in lowercase", () => {
    expect(MembershipId.create(V4.toUpperCase()).value).toBe(V4);
  });

  it("equals another MembershipId built from the same UUID in a different case", () => {
    expect(MembershipId.create(V4).equals(MembershipId.create(V4.toUpperCase()))).toBe(true);
  });

  it("does not equal a different MembershipId", () => {
    expect(MembershipId.create(V4).equals(MembershipId.create(V7))).toBe(false);
  });
});
