import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { parseInviteId, toPublicInviteId } from "./invite-id.ts";

const UUID = "0193a5e3-7b1c-7d2e-8f3a-4b5c6d7e8f01";

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("parseInviteId", () => {
  it.each([
    ["no prefix", UUID],
    ["a mem_ id", `mem_${UUID}`],
    ["a ws_ id", `ws_${UUID}`],
    ["a usr_ id", "usr_0193a5e37b1c7d2e8f3a4b5c6d7e8f01"],
    ["an uppercase UUID", `inv_${UUID.toUpperCase()}`],
    ["a UUID without dashes", "inv_0193a5e37b1c7d2e8f3a4b5c6d7e8f01"],
    ["only the prefix", "inv_"],
    ["an empty string", ""],
    ["trailing characters", `inv_${UUID}x`],
    ["a trailing newline", `inv_${UUID}\n`],
    ["a short id", "inv_123"],
  ])("throws VF_NOT_FOUND for %s", (_n, raw) => {
    const caught = catchError(() => parseInviteId(raw));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("VF_NOT_FOUND");
  });

  it("does not echo the input in the error", () => {
    const caught = catchError(() => parseInviteId("inv_distinctive-input-text"));

    expect(caught).toBeInstanceOf(DomainError);
    expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain(
      "distinctive-input-text",
    );
  });

  it("returns the dashed lowercase UUID inside inv_<uuid>", () => {
    expect(parseInviteId(`inv_${UUID}`)).toBe(UUID);
  });
});

describe("toPublicInviteId", () => {
  it("gives inv_ plus the dashed lowercase UUID", () => {
    expect(toPublicInviteId(UUID)).toBe(`inv_${UUID}`);
  });

  it("round-trips with parseInviteId", () => {
    expect(parseInviteId(toPublicInviteId(UUID))).toBe(UUID);
  });
});
