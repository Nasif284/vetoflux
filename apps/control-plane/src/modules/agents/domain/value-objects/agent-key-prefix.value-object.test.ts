import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentKeyModes } from "../enums/agent-key-mode.enum.ts";
import { AgentKeyPrefix } from "./agent-key-prefix.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("AgentKeyPrefix", () => {
  it.each([
    ["an empty string", ""],
    ["11 characters", "vf_live_abc"],
    ["13 characters", "vf_live_abcde"],
    ["a wrong mode word", "vf_prod_abcd"],
    ["a wrong start", "xx_live_abcd"],
    ["upper case letters in the mode word", "VF_LIVE_abcd"],
  ])("refuses %s as malformed key material", (_label, raw) => {
    const error = thrown(() => AgentKeyPrefix.create(raw));
    expect(error.code).toBe(ErrorCodes.INTERNAL);
  });

  it("accepts a live prefix and reports the live mode", () => {
    const prefix = AgentKeyPrefix.create("vf_live_abcd");
    expect(prefix.value).toBe("vf_live_abcd");
    expect(prefix.mode).toBe(AgentKeyModes.LIVE);
  });

  it("accepts a test prefix and reports the test mode", () => {
    const prefix = AgentKeyPrefix.create("vf_test_wxyz");
    expect(prefix.value).toBe("vf_test_wxyz");
    expect(prefix.mode).toBe(AgentKeyModes.TEST);
  });
});
