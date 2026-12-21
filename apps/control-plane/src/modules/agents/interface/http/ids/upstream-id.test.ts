import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentsErrors } from "../../../domain/errors/agents.errors.ts";
import { parseUpstreamId, toPublicUpstreamId } from "./upstream-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("parseUpstreamId", () => {
  it.each([
    ["no prefix", UUID],
    ["an agt_ id", `agt_${UUID}`],
    ["a key_ id", `key_${UUID}`],
    ["a ws_ id", `ws_${UUID}`],
    ["an uppercase UUID", `up_${UUID.toUpperCase()}`],
    ["a UUID without dashes", "up_0193a5e17b1c7d2e8f3a4b5c6d7e8f01"],
    ["only the prefix", "up_"],
    ["an empty string", ""],
    ["trailing characters", `up_${UUID}x`],
    ["a trailing newline", `up_${UUID}\n`],
    ["a short id", "up_123"],
  ])("throws VF_NOT_FOUND for %s", (_n, raw) => {
    const caught = catchError(() => parseUpstreamId(raw));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("VF_NOT_FOUND");
  });

  it("throws the module's own upstreamNotFound error", () => {
    const caught = catchError(() => parseUpstreamId("up_123"));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).message).toBe(AgentsErrors.upstreamNotFound().message);
  });

  it("does not echo the input in the error", () => {
    const caught = catchError(() => parseUpstreamId("up_distinctive-input-text"));

    expect(caught).toBeInstanceOf(DomainError);
    expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain(
      "distinctive-input-text",
    );
  });

  it("returns the dashed lowercase UUID inside up_<uuid>", () => {
    expect(parseUpstreamId(`up_${UUID}`)).toBe(UUID);
  });
});

describe("toPublicUpstreamId", () => {
  it("gives up_ plus the dashed lowercase UUID", () => {
    expect(toPublicUpstreamId(UUID)).toBe(`up_${UUID}`);
  });

  it("round-trips with parseUpstreamId", () => {
    expect(parseUpstreamId(toPublicUpstreamId(UUID))).toBe(UUID);
  });
});
