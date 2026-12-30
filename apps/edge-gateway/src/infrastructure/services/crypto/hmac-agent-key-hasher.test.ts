import { describe, expect, it } from "vitest";
import { AgentKey } from "../../../domain/value-objects/agent-key.value-object.ts";
import { HmacAgentKeyHasher } from "./hmac-agent-key-hasher.ts";

// The vector in packages/crypto/src/hmac.test.ts.
const AGENT_KEY = "vf_live_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG";
const EXPECTED_HASH = "9881453e79a4b2eb74f67eb795aecf244e7f34fd075c6d8d32f38317850d60b8";

function aPepper(length = 32): Uint8Array {
  return Uint8Array.from({ length }, (_, index) => index);
}

function hashHex(hasher: HmacAgentKeyHasher): string {
  return Buffer.from(hasher.hash(AgentKey.parse(AGENT_KEY))).toString("hex");
}

describe("HmacAgentKeyHasher", () => {
  it("hashes the shared agent-key vector to the same value as S4", () => {
    expect(hashHex(new HmacAgentKeyHasher(aPepper()))).toBe(EXPECTED_HASH);
  });

  it.each([0, 31])("refuses a pepper of %i bytes at construction", (length) => {
    expect(() => new HmacAgentKeyHasher(aPepper(length))).toThrow(Error);
  });

  it("is not changed when the caller changes the pepper array afterwards", () => {
    const pepper = aPepper();
    const hasher = new HmacAgentKeyHasher(pepper);

    pepper.fill(0);

    expect(hashHex(hasher)).toBe(EXPECTED_HASH);
  });
});
