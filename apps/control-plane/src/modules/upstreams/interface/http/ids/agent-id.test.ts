import { describe, expect, it } from "vitest";
import { toPublicAgentId } from "./agent-id.ts";

const UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";

describe("toPublicAgentId", () => {
  it("gives agt_ plus the dashed lowercase UUID", () => {
    expect(toPublicAgentId(UUID)).toBe(`agt_${UUID}`);
  });
});
