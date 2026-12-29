import { randomBytes } from "node:crypto";
import { seal } from "@vetoflux/crypto";
import { describe, expect, it } from "vitest";
import type { IOAuthState } from "../../../application/ports/services/oauth-state-sealer.port.ts";
import { AesGcmOAuthStateSealer } from "./aes-gcm-oauth-state-sealer.ts";

const key = new Uint8Array(randomBytes(32));
const encoder = new TextEncoder();

const state: IOAuthState = {
  state: "state-value-Zk3pQ9",
  nonce: "nonce-value-Wm7xT2",
  codeVerifier: "verifier-value-Hq5rB8",
  returnTo: "/workspaces/distinctive-path",
  expiresAt: new Date("2030-01-01T00:00:00.000Z"),
};

function sealRaw(plaintext: string, associatedData = "oauth_state", withKey = key): string {
  const sealed = seal(withKey, encoder.encode(plaintext), encoder.encode(associatedData));
  return Buffer.concat([sealed.nonce, sealed.ciphertext]).toString("base64url");
}

function validJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    state: state.state,
    nonce: state.nonce,
    codeVerifier: state.codeVerifier,
    returnTo: state.returnTo,
    expiresAt: state.expiresAt.getTime(),
    ...overrides,
  });
}

describe("AesGcmOAuthStateSealer", () => {
  const sealer = new AesGcmOAuthStateSealer(key);

  it("refuses a key that is not 32 bytes", () => {
    expect(() => new AesGcmOAuthStateSealer(new Uint8Array(16))).toThrow();
    expect(() => new AesGcmOAuthStateSealer(new Uint8Array(33))).toThrow();
  });

  it("opens what it sealed, with all five fields equal", () => {
    expect(sealer.open(sealer.seal(state))).toEqual(state);
  });

  it("seals to a cookie-safe string that hides the state contents", () => {
    const sealed = sealer.seal(state);
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    for (const secret of [state.state, state.nonce, state.codeVerifier, state.returnTo]) {
      expect(sealed).not.toContain(secret);
    }
  });

  it("uses a fresh nonce, so sealing the same state twice differs and both open", () => {
    const first = sealer.seal(state);
    const second = sealer.seal(state);
    expect(first).not.toBe(second);
    expect(sealer.open(first)).toEqual(state);
    expect(sealer.open(second)).toEqual(state);
  });

  it("returns null for a value sealed with another key", () => {
    const other = new AesGcmOAuthStateSealer(new Uint8Array(randomBytes(32)));
    expect(sealer.open(other.seal(state))).toBeNull();
  });

  it("returns null when one character was changed", () => {
    const sealed = sealer.seal(state);
    const middle = Math.floor(sealed.length / 2);
    const replacement = sealed[middle] === "A" ? "B" : "A";
    const tampered = sealed.slice(0, middle) + replacement + sealed.slice(middle + 1);
    expect(sealer.open(tampered)).toBeNull();
  });

  it("returns null when the value was truncated", () => {
    const sealed = sealer.seal(state);
    expect(sealer.open(sealed.slice(0, -4))).toBeNull();
  });

  it("returns null, without throwing, for unreadable input", () => {
    expect(sealer.open("")).toBeNull();
    expect(sealer.open("not base64!")).toBeNull();
    expect(sealer.open("AAAA")).toBeNull();
  });

  it("returns null for a value over 4096 characters", () => {
    expect(sealer.open("A".repeat(5000))).toBeNull();
  });

  it("returns null for a value sealed with different associated data", () => {
    expect(sealer.open(sealRaw(validJson(), "0190aaaa-bbbb|email_verify"))).toBeNull();
  });

  it("returns null when the authenticated plaintext is not JSON", () => {
    expect(sealer.open(sealRaw("this is not json"))).toBeNull();
  });

  it("returns null when the authenticated JSON has the wrong shape", () => {
    expect(sealer.open(sealRaw('{"state":1}'))).toBeNull();
    expect(sealer.open(sealRaw(validJson({ nonce: 5 })))).toBeNull();
  });

  it("returns null when expiresAt is not a finite number", () => {
    expect(sealer.open(sealRaw(validJson({ expiresAt: "soon" })))).toBeNull();
    expect(sealer.open(sealRaw(validJson({ expiresAt: null })))).toBeNull();
    expect(
      sealer.open(
        sealRaw('{"state":"a","nonce":"b","codeVerifier":"c","returnTo":"/","expiresAt":1e999}'),
      ),
    ).toBeNull();
  });

  it("opens a well-formed value in the planned format", () => {
    expect(sealer.open(sealRaw(validJson()))).toEqual(state);
  });

  it("does not check expiry: the use case does", () => {
    const expired = { ...state, expiresAt: new Date("2000-01-01T00:00:00.000Z") };
    expect(sealer.open(sealer.seal(expired))).toEqual(expired);
  });
});
