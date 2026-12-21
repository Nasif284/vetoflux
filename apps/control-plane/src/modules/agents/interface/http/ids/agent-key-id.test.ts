import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentsErrors } from "../../../domain/errors/agents.errors.ts";
import { parseAgentKeyId, toPublicAgentKeyId } from "./agent-key-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("parseAgentKeyId", () => {
  it.each([
    ["no prefix", UUID],
    ["an agt_ id", `agt_${UUID}`],
    ["an up_ id", `up_${UUID}`],
    ["a ws_ id", `ws_${UUID}`],
    ["an uppercase UUID", `key_${UUID.toUpperCase()}`],
    ["a UUID without dashes", "key_0193a5e17b1c7d2e8f3a4b5c6d7e8f01"],
    ["only the prefix", "key_"],
    ["an empty string", ""],
    ["trailing characters", `key_${UUID}x`],
    ["a trailing newline", `key_${UUID}\n`],
    ["a short id", "key_123"],
  ])("throws VF_NOT_FOUND for %s", (_n, raw) => {
    const caught = catchError(() => parseAgentKeyId(raw));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("VF_NOT_FOUND");
  });

  it("throws the module's own keyNotFound error", () => {
    const caught = catchError(() => parseAgentKeyId("key_123"));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).message).toBe(AgentsErrors.keyNotFound().message);
  });

  it("does not echo the input in the error", () => {
    const caught = catchError(() => parseAgentKeyId("key_distinctive-input-text"));

    expect(caught).toBeInstanceOf(DomainError);
    expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain(
      "distinctive-input-text",
    );
  });

  it("returns the dashed lowercase UUID inside key_<uuid>", () => {
    expect(parseAgentKeyId(`key_${UUID}`)).toBe(UUID);
  });
});

describe("toPublicAgentKeyId", () => {
  it("gives key_ plus the dashed lowercase UUID", () => {
    expect(toPublicAgentKeyId(UUID)).toBe(`key_${UUID}`);
  });

  it("round-trips with parseAgentKeyId", () => {
    expect(parseAgentKeyId(toPublicAgentKeyId(UUID))).toBe(UUID);
  });
});
