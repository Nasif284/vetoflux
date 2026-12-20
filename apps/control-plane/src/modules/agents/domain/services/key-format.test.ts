import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { SecretText } from "../../../../shared/domain/value-objects/secret-text.value-object.ts";
import { AgentKeyModes } from "../enums/agent-key-mode.enum.ts";
import { AgentKeyPrefix } from "../value-objects/agent-key-prefix.value-object.ts";
import { KeyFormat } from "./key-format.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

const RANDOM = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";

describe("KeyFormat", () => {
  it("the test data is 43 base64url characters", () => {
    expect(RANDOM).toHaveLength(43);
  });

  it.each([
    ["an empty string", ""],
    ["42 characters", "a".repeat(42)],
    ["44 characters", "a".repeat(44)],
    ["a padding sign", `${"a".repeat(42)}=`],
    ["a plus sign (base64, not base64url)", `${"a".repeat(42)}+`],
    ["a slash (base64, not base64url)", `${"a".repeat(42)}/`],
    ["a space", `${"a".repeat(42)} `],
    ["a line break at the end", `${"a".repeat(42)}\n`],
  ])("refuses random that is %s", (_label, random) => {
    const error = thrown(() => KeyFormat.compose(AgentKeyModes.LIVE, SecretText.of(random)));
    expect(error.code).toBe(ErrorCodes.INTERNAL);
  });

  it("KeyFormat composes vf_live_ and vf_test_ keys and the 12-character prefix", () => {
    const live = KeyFormat.compose(AgentKeyModes.LIVE, SecretText.of(RANDOM));
    const test = KeyFormat.compose(AgentKeyModes.TEST, SecretText.of(RANDOM));
    expect(live.reveal()).toBe(`vf_live_${RANDOM}`);
    expect(test.reveal()).toBe(`vf_test_${RANDOM}`);

    const livePrefix = KeyFormat.prefixOf(live);
    expect(livePrefix).toBeInstanceOf(AgentKeyPrefix);
    expect(livePrefix.value).toBe("vf_live_AbCd");
    expect(livePrefix.value).toHaveLength(12);
    expect(livePrefix.mode).toBe(AgentKeyModes.LIVE);

    const testPrefix = KeyFormat.prefixOf(test);
    expect(testPrefix.value).toBe("vf_test_AbCd");
    expect(testPrefix.mode).toBe(AgentKeyModes.TEST);
    expect(KeyFormat.PREFIX_LENGTH).toBe(12);
  });

  it("returns a SecretText whose String() is [redacted]", () => {
    const key = KeyFormat.compose(AgentKeyModes.LIVE, SecretText.of(RANDOM));
    expect(key).toBeInstanceOf(SecretText);
    expect(String(key)).toBe("[redacted]");
    expect(JSON.stringify({ key })).not.toContain(RANDOM);
  });
});
