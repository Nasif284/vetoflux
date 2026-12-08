import { describe, expect, it } from "vitest";
import { parseWorkspaceId } from "./workspace-id.ts";

const UUID = "0193a5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8b";

describe("parseWorkspaceId", () => {
  it("returns the bare UUID for ws_ plus a canonical lowercase UUID", () => {
    expect(parseWorkspaceId(`ws_${UUID}`)).toBe(UUID);
  });

  it.each([
    ["undefined", undefined],
    ["a number", 42],
    ["null", null],
    ["an object", { id: `ws_${UUID}` }],
    ["an array", [`ws_${UUID}`]],
    ["an empty string", ""],
    ["ws_ alone", "ws_"],
    ["a missing prefix", UUID],
    ["an uppercase prefix", `WS_${UUID}`],
    ["another prefix", `usr_${UUID}`],
    ["uppercase hex", `ws_${UUID.toUpperCase()}`],
    ["mixed-case hex", `ws_0193A5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8b`],
    ["no hyphens", `ws_${UUID.replaceAll("-", "")}`],
    ["a character before", `x ws_${UUID}`],
    ["a character after", `ws_${UUID}x`],
    ["a path suffix", `ws_${UUID}/x`],
    ["a trailing newline", `ws_${UUID}\n`],
    ["a leading space", ` ws_${UUID}`],
    ["a trailing space", `ws_${UUID} `],
    ["a too-short value", `ws_${UUID.slice(0, -1)}`],
    ["a too-long value", `ws_${UUID}0`],
    ["non-hex characters", "ws_0193a5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8g"],
    ["path traversal", "ws_../../etc"],
    ["ws_nope", "ws_nope"],
  ])("refuses %s", (_name, value) => {
    expect(parseWorkspaceId(value)).toBeUndefined();
  });
});
