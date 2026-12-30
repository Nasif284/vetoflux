import { inspect } from "node:util";
import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { KeyModes } from "../enums/key-mode.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";
import { AgentKey } from "./agent-key.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

// Built at run time, so no literal here looks like a real key to a secret scanner.
const RANDOM_PART = "Zq7-_".repeat(9).slice(0, 43);
const LIVE_KEY = `vf_live_${RANDOM_PART}`;
const TEST_KEY = `vf_test_${RANDOM_PART}`;

describe("AgentKey", () => {
  it.each([
    ["an empty string", ""],
    ["the prefix alone", "vf_live_"],
    ["42 characters after the prefix", `vf_live_${"a".repeat(42)}`],
    ["44 characters after the prefix", `vf_live_${"a".repeat(44)}`],
    ["an unknown mode", `vf_prod_${"a".repeat(43)}`],
    ["an upper case prefix", `VF_LIVE_${"a".repeat(43)}`],
    ["no prefix", "a".repeat(51)],
    ["a plus sign (not base64url)", `vf_live_${"a".repeat(42)}+`],
    ["a slash (not base64url)", `vf_live_${"a".repeat(42)}/`],
    ["base64 padding", `vf_live_${"a".repeat(42)}=`],
    ["a non-ASCII letter", `vf_live_${"a".repeat(42)}é`],
    ["a leading space", ` ${LIVE_KEY}`],
    ["a trailing space", `${LIVE_KEY} `],
    ["a trailing line break", `${LIVE_KEY}\n`],
    ["a Bearer scheme left on", `Bearer ${LIVE_KEY}`],
  ])("refuses %s", (_label, raw) => {
    const error = thrown(() => AgentKey.parse(raw));
    const expected = EdgeGatewayErrors.agentKeyInvalid();
    expect(error.code).toBe(ErrorCodes.KEY_INVALID);
    expect(error.message).toBe(expected.message);
    expect(error.details).toEqual(expected.details);
  });

  it("never puts the rejected input into the error", () => {
    const error = thrown(() => AgentKey.parse(`${LIVE_KEY}x`));
    const everything = [
      error.message,
      String(error),
      error.stack ?? "",
      JSON.stringify(error),
      inspect(error, { depth: Infinity, showHidden: true }),
    ].join("\n");
    expect(everything).not.toContain(RANDOM_PART);
  });

  it.each([
    ["live", LIVE_KEY, KeyModes.LIVE],
    ["test", TEST_KEY, KeyModes.TEST],
  ])("accepts a %s key and reads its mode from the prefix", (_label, raw, mode) => {
    const key = AgentKey.parse(raw);
    expect(key.mode).toBe(mode);
    expect(key.reveal()).toBe(raw);
  });

  it("accepts every base64url character", () => {
    const raw = `vf_live_${"AZaz09-_".repeat(6).slice(0, 43)}`;
    expect(AgentKey.parse(raw).reveal()).toBe(raw);
  });

  it.each([
    ["String()", (key: AgentKey) => String(key)],
    ["a template string", (key: AgentKey) => `key: ${key as unknown as string}`],
    ["JSON.stringify", (key: AgentKey) => JSON.stringify(key)],
    ["JSON.stringify, nested", (key: AgentKey) => JSON.stringify({ request: { keys: [key] } })],
    ["util.inspect", (key: AgentKey) => inspect(key)],
    ["util.inspect, showHidden", (key: AgentKey) => inspect(key, { showHidden: true })],
    [
      "util.inspect, nested",
      (key: AgentKey) => inspect({ request: { keys: [key] } }, { depth: Infinity }),
    ],
    [
      "util.inspect, nested and showHidden",
      (key: AgentKey) =>
        inspect({ request: { keys: [key] } }, { depth: Infinity, showHidden: true }),
    ],
  ])("never prints itself through %s", (_label, print) => {
    const printed = print(AgentKey.parse(LIVE_KEY));
    expect(printed).not.toContain(LIVE_KEY);
    expect(printed).not.toContain(RANDOM_PART);
  });
});
