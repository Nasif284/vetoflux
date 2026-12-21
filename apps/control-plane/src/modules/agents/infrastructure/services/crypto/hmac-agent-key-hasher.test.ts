import { hmacSha256 } from "@vetoflux/crypto";
import { describe, expect, it } from "vitest";
import { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import { AgentKeyHash } from "../../../domain/value-objects/agent-key-hash.value-object.ts";
import { HmacAgentKeyHasher } from "./hmac-agent-key-hasher.ts";

const PEPPER = Uint8Array.from({ length: 32 }, (_, index) => index);
const KEY = "vf_live_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG";

describe("HmacAgentKeyHasher", () => {
  it("returns the HMAC-SHA-256 of the key text under the pepper", () => {
    const hash = new HmacAgentKeyHasher(PEPPER).hash(SecretText.of(KEY));

    expect(hash).toBeInstanceOf(AgentKeyHash);
    expect(hash.bytes()).toEqual(hmacSha256(PEPPER, KEY));
  });

  it("matches the agent-key vector shared with S1", () => {
    const hash = new HmacAgentKeyHasher(PEPPER).hash(SecretText.of(KEY));

    expect(Buffer.from(hash.bytes()).toString("hex")).toBe(
      "9881453e79a4b2eb74f67eb795aecf244e7f34fd075c6d8d32f38317850d60b8",
    );
  });

  it("is deterministic for the same key", () => {
    const hasher = new HmacAgentKeyHasher(PEPPER);

    expect(hasher.hash(SecretText.of(KEY)).bytes()).toEqual(
      hasher.hash(SecretText.of(KEY)).bytes(),
    );
  });

  it("gives another hash for another key", () => {
    const hasher = new HmacAgentKeyHasher(PEPPER);

    expect(hasher.hash(SecretText.of(KEY)).bytes()).not.toEqual(
      hasher.hash(SecretText.of(`${KEY}x`)).bytes(),
    );
  });

  it("gives a different hash under a different pepper", () => {
    const other = new Uint8Array(32).fill(9);

    const first = new HmacAgentKeyHasher(PEPPER).hash(SecretText.of(KEY));
    const second = new HmacAgentKeyHasher(other).hash(SecretText.of(KEY));

    expect(first.bytes()).not.toEqual(second.bytes());
  });

  it("refuses a pepper shorter than 32 bytes, as hmacSha256 does", () => {
    const refuse = () =>
      new HmacAgentKeyHasher(new Uint8Array(31).fill(1)).hash(SecretText.of(KEY));

    expect(refuse).toThrow(Error);
  });
});
