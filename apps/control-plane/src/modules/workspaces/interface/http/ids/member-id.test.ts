import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { parseMemberId, toPublicMemberId } from "./member-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("parseMemberId", () => {
  it.each([
    ["no prefix", UUID],
    ["a usr_ id", "usr_0193a5e17b1c7d2e8f3a4b5c6d7e8f01"],
    ["a ws_ id", `ws_${UUID}`],
    ["an uppercase UUID", `mem_${UUID.toUpperCase()}`],
    ["a UUID without dashes", "mem_0193a5e17b1c7d2e8f3a4b5c6d7e8f01"],
    ["only the prefix", "mem_"],
    ["an empty string", ""],
    ["trailing characters", `mem_${UUID}x`],
    ["a trailing newline", `mem_${UUID}\n`],
    ["a short id", "mem_123"],
  ])("throws VF_NOT_FOUND for %s", (_n, raw) => {
    const caught = catchError(() => parseMemberId(raw));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("VF_NOT_FOUND");
  });

  it("does not echo the input in the error", () => {
    const caught = catchError(() => parseMemberId("mem_distinctive-input-text"));

    expect(caught).toBeInstanceOf(DomainError);
    expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain(
      "distinctive-input-text",
    );
  });

  it("returns the dashed lowercase UUID inside mem_<uuid>", () => {
    expect(parseMemberId(`mem_${UUID}`)).toBe(UUID);
  });
});

describe("toPublicMemberId", () => {
  it("gives mem_ plus the dashed lowercase UUID", () => {
    expect(toPublicMemberId(UUID)).toBe(`mem_${UUID}`);
  });

  it("round-trips with parseMemberId", () => {
    expect(parseMemberId(toPublicMemberId(UUID))).toBe(UUID);
  });
});
