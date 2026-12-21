import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentsErrors } from "../../../domain/errors/agents.errors.ts";
import { parseAgentId, toPublicAgentId } from "./agent-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

function catchError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("parseAgentId", () => {
  it.each([
    ["no prefix", UUID],
    ["an up_ id", `up_${UUID}`],
    ["a key_ id", `key_${UUID}`],
    ["a ws_ id", `ws_${UUID}`],
    ["an uppercase UUID", `agt_${UUID.toUpperCase()}`],
    ["a UUID without dashes", "agt_0193a5e17b1c7d2e8f3a4b5c6d7e8f01"],
    ["only the prefix", "agt_"],
    ["an empty string", ""],
    ["trailing characters", `agt_${UUID}x`],
    ["a trailing newline", `agt_${UUID}\n`],
    ["a short id", "agt_123"],
  ])("throws VF_NOT_FOUND for %s", (_n, raw) => {
    const caught = catchError(() => parseAgentId(raw));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).code).toBe("VF_NOT_FOUND");
  });

  it("throws the module's own agentNotFound error", () => {
    const caught = catchError(() => parseAgentId("agt_123"));

    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).message).toBe(AgentsErrors.agentNotFound().message);
  });

  it("does not echo the input in the error", () => {
    const caught = catchError(() => parseAgentId("agt_distinctive-input-text"));

    expect(caught).toBeInstanceOf(DomainError);
    expect(JSON.stringify(caught, Object.getOwnPropertyNames(caught))).not.toContain(
      "distinctive-input-text",
    );
  });

  it("returns the dashed lowercase UUID inside agt_<uuid>", () => {
    expect(parseAgentId(`agt_${UUID}`)).toBe(UUID);
  });
});

describe("toPublicAgentId", () => {
  it("gives agt_ plus the dashed lowercase UUID", () => {
    expect(toPublicAgentId(UUID)).toBe(`agt_${UUID}`);
  });

  it("round-trips with parseAgentId", () => {
    expect(parseAgentId(toPublicAgentId(UUID))).toBe(UUID);
  });
});
