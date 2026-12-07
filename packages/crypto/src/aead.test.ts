import { createCipheriv } from "node:crypto";

import { describe, expect, it } from "vitest";

import { DecryptionError, localKeyProvider, openWithAad, sealWithAad } from "./index.ts";

const VERSION_BYTE = 0x01;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const OVERHEAD = 1 + NONCE_LENGTH + TAG_LENGTH;

const encoder = new TextEncoder();

function makeKey(seed = 0): Uint8Array {
  return new Uint8Array(32).map((_, i) => (i + seed) & 0xff);
}

function flipByte(bytes: Uint8Array, index: number): Uint8Array {
  const changed = new Uint8Array(bytes);
  changed[index] = (changed[index] ?? 0) ^ 0x01;
  return changed;
}

function catchError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

const aad = encoder.encode("vf_control/email_outbox/1");
const plaintext = encoder.encode("hello vetoflux, this is a message");

describe("openWithAad", () => {
  it("openWithAad fails when the associated data differs", () => {
    const key = makeKey();
    const sealed = sealWithAad(key, plaintext, aad);
    const otherRow = encoder.encode("vf_control/email_outbox/2");
    expect(() => openWithAad(key, sealed, otherRow)).toThrow(DecryptionError);
    expect(() => openWithAad(key, sealed, new Uint8Array(0))).toThrow(DecryptionError);
    // Control: the right associated data still opens it.
    expect(openWithAad(key, sealed, aad)).toEqual(plaintext);
  });

  it("openWithAad fails when one ciphertext byte or the tag changes", () => {
    const key = makeKey();
    const sealed = sealWithAad(key, plaintext, aad);
    // Every byte: version, nonce, ciphertext and tag.
    for (let i = 0; i < sealed.length; i += 1) {
      expect(() => openWithAad(key, flipByte(sealed, i), aad)).toThrow(DecryptionError);
    }
    // Spot checks by region.
    expect(() => openWithAad(key, flipByte(sealed, 0), aad)).toThrow(DecryptionError);
    expect(() => openWithAad(key, flipByte(sealed, 1), aad)).toThrow(DecryptionError);
    expect(() => openWithAad(key, flipByte(sealed, 13), aad)).toThrow(DecryptionError);
    expect(() => openWithAad(key, flipByte(sealed, sealed.length - 1), aad)).toThrow(
      DecryptionError,
    );
  });

  it("openWithAad fails with a different key", () => {
    const sealed = sealWithAad(makeKey(0), plaintext, aad);
    expect(() => openWithAad(makeKey(1), sealed, aad)).toThrow(DecryptionError);
    expect(() => openWithAad(flipByte(makeKey(0), 31), sealed, aad)).toThrow(DecryptionError);
  });

  it("openWithAad fails on truncated input and an unknown version", () => {
    const key = makeKey();
    const sealed = sealWithAad(key, plaintext, aad);

    expect(() => openWithAad(key, new Uint8Array(0), aad)).toThrow(DecryptionError);
    expect(() => openWithAad(key, sealed.slice(0, 1), aad)).toThrow(DecryptionError);
    expect(() => openWithAad(key, sealed.slice(0, OVERHEAD - 1), aad)).toThrow(DecryptionError);
    expect(() => openWithAad(key, sealed.slice(0, sealed.length - 1), aad)).toThrow(
      DecryptionError,
    );

    for (const version of [0x00, 0x02, 0xff]) {
      const changed = new Uint8Array(sealed);
      changed[0] = version;
      expect(() => openWithAad(key, changed, aad)).toThrow(DecryptionError);
    }
  });

  it("the DecryptionError message gives no detail", () => {
    const key = makeKey();
    const sealed = sealWithAad(key, plaintext, aad);
    const unknownVersion = new Uint8Array(sealed);
    unknownVersion[0] = 0x02;

    const failures: Array<() => unknown> = [
      () => openWithAad(key, sealed, encoder.encode("other")),
      () => openWithAad(makeKey(9), sealed, aad),
      () => openWithAad(key, flipByte(sealed, 0), aad),
      () => openWithAad(key, flipByte(sealed, 5), aad),
      () => openWithAad(key, flipByte(sealed, 20), aad),
      () => openWithAad(key, flipByte(sealed, sealed.length - 1), aad),
      () => openWithAad(key, new Uint8Array(10), aad),
      () => openWithAad(key, sealed.slice(0, sealed.length - 1), aad),
      () => openWithAad(key, unknownVersion, aad),
    ];

    for (const failure of failures) {
      const error = catchError(failure);
      expect(error).toBeInstanceOf(DecryptionError);
      expect(error).toBeInstanceOf(Error);
      if (error instanceof Error) {
        expect(error.name).toBe("DecryptionError");
        expect(error.message).toBe("decryption failed");
      }
    }
  });
});

describe("key length", () => {
  it("sealWithAad and openWithAad refuse a key that is not 32 bytes", () => {
    const sealed = sealWithAad(makeKey(), plaintext, aad);
    for (const length of [16, 31, 33, 0]) {
      const badKey = new Uint8Array(length);
      expect(() => sealWithAad(badKey, plaintext, aad)).toThrow(RangeError);
      expect(() => openWithAad(badKey, sealed, aad)).toThrow(RangeError);
    }
  });
});

describe("sealWithAad", () => {
  it("sealWithAad never reuses a nonce across 10k calls", () => {
    const key = makeKey();
    const nonces = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      const sealed = sealWithAad(key, plaintext, aad);
      nonces.add(Buffer.from(sealed.slice(1, 1 + NONCE_LENGTH)).toString("hex"));
    }
    expect(nonces.size).toBe(10_000);
  });

  it("sealWithAad output has the version byte and the expected length, and does not contain the plaintext", () => {
    const key = makeKey();
    const sealed = sealWithAad(key, plaintext, aad);
    expect(sealed[0]).toBe(VERSION_BYTE);
    expect(sealed.length).toBe(29 + plaintext.length);
    expect(Buffer.from(sealed).includes(Buffer.from(plaintext))).toBe(false);

    expect(sealWithAad(key, new Uint8Array(0), aad).length).toBe(29);
  });

  it("seal then open round-trips, including empty plaintext", () => {
    const key = makeKey();
    expect(openWithAad(key, sealWithAad(key, plaintext, aad), aad)).toEqual(plaintext);
    expect(openWithAad(key, sealWithAad(key, new Uint8Array(0), aad), aad)).toEqual(
      new Uint8Array(0),
    );
    expect(
      openWithAad(key, sealWithAad(key, plaintext, new Uint8Array(0)), new Uint8Array(0)),
    ).toEqual(plaintext);
    const large = new Uint8Array(100_000).map((_, i) => i & 0xff);
    expect(openWithAad(key, sealWithAad(key, large, aad), aad)).toEqual(large);
  });

  it("AES-256-GCM matches a known vector", () => {
    // Fixed key, nonce and associated data; the expected bytes come from node:crypto directly,
    // then are laid out by hand as 0x01 | nonce | ciphertext | tag.
    const key = new Uint8Array(
      Buffer.from("feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308", "hex"),
    );
    const nonce = new Uint8Array(Buffer.from("cafebabefacedbaddecaf888", "hex"));
    const knownAad = new Uint8Array(Buffer.from("feedfacedeadbeeffeedfacedeadbeefabaddad2", "hex"));
    const message = encoder.encode("known vector plaintext for the layout check");

    const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_LENGTH });
    cipher.setAAD(knownAad);
    const ciphertext = Buffer.concat([cipher.update(message), cipher.final()]);
    const tag = cipher.getAuthTag();

    const sealed = new Uint8Array(
      Buffer.concat([Buffer.from([VERSION_BYTE]), Buffer.from(nonce), ciphertext, tag]),
    );
    expect(sealed.length).toBe(29 + message.length);
    expect(openWithAad(key, sealed, knownAad)).toEqual(message);
    expect(() => openWithAad(key, sealed, encoder.encode("wrong"))).toThrow(DecryptionError);
  });

  it("AES-256-GCM matches the published GCM test case 16", () => {
    // McGrew and Viega, "The Galois/Counter Mode of Operation", test case 16 (256-bit key,
    // 96-bit IV, with associated data). The expected bytes are written out, not computed here,
    // so this checks the algorithm independently of node:crypto's encrypt side.
    const hex = (text: string) => new Uint8Array(Buffer.from(text, "hex"));
    const key = hex("feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308");
    const nonce = hex("cafebabefacedbaddecaf888");
    const knownAad = hex("feedfacedeadbeeffeedfacedeadbeefabaddad2");
    const plaintext = hex(
      "d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72" +
        "1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39",
    );
    const ciphertext = hex(
      "522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa" +
        "8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662",
    );
    const tag = hex("76fc6ece0f4e1768cddf8853bb2d551b");

    const sealed = new Uint8Array([VERSION_BYTE, ...nonce, ...ciphertext, ...tag]);

    expect(openWithAad(key, sealed, knownAad)).toEqual(plaintext);
  });
});

describe("localKeyProvider", () => {
  it("localKeyProvider refuses a key that is not 32 bytes", () => {
    for (const length of [16, 31, 33, 0]) {
      expect(() => localKeyProvider(new Uint8Array(length))).toThrow(RangeError);
    }
    expect(() => localKeyProvider(makeKey())).not.toThrow();
  });

  it("localKeyProvider copies the key", async () => {
    const original = makeKey();
    const expected = new Uint8Array(original);
    const provider = localKeyProvider(original);

    original.fill(0xaa);
    expect(await provider.dataKey()).toEqual(expected);
  });
});
