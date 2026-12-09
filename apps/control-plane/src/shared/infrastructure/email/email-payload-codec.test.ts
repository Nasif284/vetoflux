import { open, seal } from "@vetoflux/crypto";
import { describe, expect, it } from "vitest";
import { openEmailPayload, sealEmailPayload } from "./email-payload-codec.ts";

const KEY = new Uint8Array(32).fill(7);
const OTHER_KEY = new Uint8Array(32).fill(8);
const ROW_ID = "0190a1b2-0000-7000-8000-0000000a0001";
const OTHER_ROW_ID = "0190a1b2-0000-7000-8000-0000000a0002";
const TEMPLATE = "signup_continue";
const OTHER_TEMPLATE = "signup_existing_account";
const TOKEN = "tok-SECRET-abc123XYZ";
const LINK = `https://app.example.com/signup/complete#token=${TOKEN}`;
const PAYLOAD = { signup_url: LINK };
const BINDING = { rowId: ROW_ID, template: TEMPLATE };
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

const encoder = new TextEncoder();

function associatedData(rowId: string, template: string): Uint8Array {
  return encoder.encode(`${rowId}|${template}`);
}

function joinNonce(sealed: { nonce: Uint8Array; ciphertext: Uint8Array }): Uint8Array {
  const joined = new Uint8Array(sealed.nonce.length + sealed.ciphertext.length);
  joined.set(sealed.nonce, 0);
  joined.set(sealed.ciphertext, sealed.nonce.length);
  return joined;
}

function sealRaw(plaintext: Uint8Array): Uint8Array {
  return joinNonce(seal(KEY, plaintext, associatedData(ROW_ID, TEMPLATE)));
}

function sealOldWay(
  key: Uint8Array,
  id: string,
  template: string,
  payload: Record<string, string>,
): Uint8Array {
  return joinNonce(
    seal(key, encoder.encode(JSON.stringify(payload)), associatedData(id, template)),
  );
}

describe("email payload codec", () => {
  it("seal then open with the same key and binding returns the payload", () => {
    const sealed = sealEmailPayload(KEY, BINDING, PAYLOAD);

    expect(openEmailPayload(KEY, BINDING, sealed)).toEqual(PAYLOAD);
  });

  it("the output is a 12-byte nonce followed by ciphertext and tag, and opens with @vetoflux/crypto using <rowId>|<template>", () => {
    const sealed = sealEmailPayload(KEY, BINDING, PAYLOAD);

    const plaintextLength = encoder.encode(JSON.stringify(PAYLOAD)).length;
    expect(sealed.length).toBe(NONCE_BYTES + plaintextLength + TAG_BYTES);
    const plaintext = open(
      KEY,
      { nonce: sealed.subarray(0, NONCE_BYTES), ciphertext: sealed.subarray(NONCE_BYTES) },
      associatedData(ROW_ID, TEMPLATE),
    );
    expect(plaintext).not.toBeNull();
    expect(JSON.parse(new TextDecoder().decode(plaintext ?? new Uint8Array()))).toEqual(PAYLOAD);
  });

  it("opens a payload sealed the old way, with the same key and associated data", () => {
    const oldRow = sealOldWay(KEY, ROW_ID, TEMPLATE, PAYLOAD);

    expect(openEmailPayload(KEY, BINDING, oldRow)).toEqual(PAYLOAD);
  });

  it("two seals of the same payload give different nonces", () => {
    const first = sealEmailPayload(KEY, BINDING, PAYLOAD);
    const second = sealEmailPayload(KEY, BINDING, PAYLOAD);

    expect(Buffer.from(first.subarray(0, NONCE_BYTES)).toString("hex")).not.toBe(
      Buffer.from(second.subarray(0, NONCE_BYTES)).toString("hex"),
    );
  });

  it("the stored bytes do not contain the link or token in plain text", () => {
    const stored = Buffer.from(sealEmailPayload(KEY, BINDING, PAYLOAD));

    expect(stored.includes(Buffer.from(LINK, "utf8"))).toBe(false);
    expect(stored.includes(Buffer.from(TOKEN, "utf8"))).toBe(false);
  });

  describe("open returns null", () => {
    const sealed = sealEmailPayload(KEY, BINDING, PAYLOAD);

    it("for another row id", () => {
      expect(openEmailPayload(KEY, { rowId: OTHER_ROW_ID, template: TEMPLATE }, sealed)).toBeNull();
    });

    it("for another template", () => {
      expect(openEmailPayload(KEY, { rowId: ROW_ID, template: OTHER_TEMPLATE }, sealed)).toBeNull();
    });

    it("for another key", () => {
      expect(openEmailPayload(OTHER_KEY, BINDING, sealed)).toBeNull();
    });

    it("for one flipped byte", () => {
      const tampered = new Uint8Array(sealed);
      const index = NONCE_BYTES + 1;
      tampered[index] = (tampered[index] ?? 0) ^ 0x01;

      expect(openEmailPayload(KEY, BINDING, tampered)).toBeNull();
    });

    it("for truncated input, shorter than nonce plus tag, and for empty input", () => {
      expect(
        openEmailPayload(KEY, BINDING, sealed.subarray(0, NONCE_BYTES + TAG_BYTES - 1)),
      ).toBeNull();
      expect(openEmailPayload(KEY, BINDING, sealed.subarray(0, NONCE_BYTES))).toBeNull();
      expect(openEmailPayload(KEY, BINDING, new Uint8Array())).toBeNull();
    });

    it("for truncated input that cuts the end of the tag", () => {
      expect(openEmailPayload(KEY, BINDING, sealed.subarray(0, sealed.length - 1))).toBeNull();
    });

    it("for a key that is not 32 bytes", () => {
      expect(openEmailPayload(new Uint8Array(16).fill(7), BINDING, sealed)).toBeNull();
    });

    it("when the decrypted plaintext is not JSON", () => {
      expect(openEmailPayload(KEY, BINDING, sealRaw(encoder.encode("not json {")))).toBeNull();
    });

    it("when the decrypted plaintext is a JSON array", () => {
      expect(openEmailPayload(KEY, BINDING, sealRaw(encoder.encode('["a","b"]')))).toBeNull();
    });

    it("when the decrypted plaintext is JSON null", () => {
      expect(openEmailPayload(KEY, BINDING, sealRaw(encoder.encode("null")))).toBeNull();
    });

    it("when the decrypted plaintext has a non-string value", () => {
      expect(
        openEmailPayload(KEY, BINDING, sealRaw(encoder.encode('{"signup_url":"x","count":3}'))),
      ).toBeNull();
    });
  });

  it("seal throws for a 16-byte key", () => {
    expect(() => sealEmailPayload(new Uint8Array(16).fill(7), BINDING, PAYLOAD)).toThrow();
  });
});
