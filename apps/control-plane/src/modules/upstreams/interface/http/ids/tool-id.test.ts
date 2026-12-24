import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { parseToolId, toPublicToolId } from "./tool-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("parseToolId", () => {
  it.each([
    ["no prefix", UUID],
    ["an up_ id", `up_${UUID}`],
    ["an fp_ id", `fp_${UUID}`],
    ["a ws_ id", `ws_${UUID}`],
    ["an uppercase UUID", `tool_${UUID.toUpperCase()}`],
    ["a UUID without dashes", "tool_0193a5e17b1c7d2e8f3a4b5c6d7e8f01"],
    ["only the prefix", "tool_"],
    ["an empty string", ""],
    ["trailing characters", `tool_${UUID}x`],
    ["a trailing newline", `tool_${UUID}\n`],
    ["a short id", "tool_123"],
  ])("throws VF_NOT_FOUND for %s", (_n, raw) => {
    const caught = catchError(() => parseToolId(raw));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("VF_NOT_FOUND");
  });

  it("does not echo the input in the error", () => {
    const caught = catchError(() => parseToolId("tool_distinctive-input-text"));

    expect(caught).toBeInstanceOf(DomainError);
    expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain(
      "distinctive-input-text",
    );
  });

  it("returns the dashed lowercase UUID inside tool_<uuid>", () => {
    expect(parseToolId(`tool_${UUID}`)).toBe(UUID);
  });
});

describe("toPublicToolId", () => {
  it("gives tool_ plus the dashed lowercase UUID", () => {
    expect(toPublicToolId(UUID)).toBe(`tool_${UUID}`);
  });

  it("round-trips with parseToolId", () => {
    expect(parseToolId(toPublicToolId(UUID))).toBe(UUID);
  });
});
