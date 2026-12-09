import { describe, it, expect } from "vitest";
import { open, seal } from "./aead.ts";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
const fromHex = (value: string): Uint8Array => new Uint8Array(Buffer.from(value, "hex"));
const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value);

const key = new Uint8Array(32).fill(7);
const plaintext = utf8("upstream-api-key-123");
const associatedData = utf8("workspace-1|credential-9");

const flipBit = (bytes: Uint8Array, index: number): Uint8Array => {
  const copy = new Uint8Array(bytes);
  copy[index] = (copy[index] ?? 0) ^ 0x01;
  return copy;
};

describe("aead", () => {
  it("seal then open returns the plaintext", () => {
    const sealed = seal(key, plaintext, associatedData);
    const opened = open(key, sealed, associatedData);
    expect(opened).not.toBeNull();
    expect(hex(opened ?? new Uint8Array())).toBe(hex(plaintext));
  });

  it("open returns null when ciphertext, tag, nonce or associated data is changed by one bit", () => {
    const sealed = seal(key, plaintext, associatedData);
    const lastIndex = sealed.ciphertext.length - 1;

    expect(
      open(key, { nonce: sealed.nonce, ciphertext: flipBit(sealed.ciphertext, 0) }, associatedData),
    ).toBeNull();
    expect(
      open(
        key,
        { nonce: sealed.nonce, ciphertext: flipBit(sealed.ciphertext, lastIndex) },
        associatedData,
      ),
    ).toBeNull();
    expect(
      open(key, { nonce: flipBit(sealed.nonce, 0), ciphertext: sealed.ciphertext }, associatedData),
    ).toBeNull();
    expect(open(key, sealed, flipBit(associatedData, 0))).toBeNull();

    const untouched = open(key, sealed, associatedData);
    expect(untouched).not.toBeNull();
    expect(hex(untouched ?? new Uint8Array())).toBe(hex(plaintext));
  });

  it("open returns null for a wrong key", () => {
    const sealed = seal(key, plaintext, associatedData);
    const wrongKey = new Uint8Array(32).fill(8);
    expect(open(wrongKey, sealed, associatedData)).toBeNull();
  });

  it("seal uses a fresh 12-byte nonce each time", () => {
    const first = seal(key, plaintext, associatedData);
    const second = seal(key, plaintext, associatedData);
    expect(first.nonce.length).toBe(12);
    expect(second.nonce.length).toBe(12);
    expect(hex(first.nonce)).not.toBe(hex(second.nonce));
    expect(hex(first.ciphertext)).not.toBe(hex(second.ciphertext));
    expect(first.ciphertext.length).toBe(plaintext.length + 16);
  });

  it("seal throws for a key that is not 32 bytes", () => {
    expect(() => seal(new Uint8Array(16), plaintext, associatedData)).toThrow(/key/i);
    expect(() => seal(new Uint8Array(31), plaintext, associatedData)).toThrow(/key/i);
  });

  it("open returns null (does not throw) for a malformed sealed value", () => {
    const sealed = seal(key, plaintext, associatedData);
    expect(open(new Uint8Array(16), sealed, associatedData)).toBeNull();
    expect(
      open(key, { nonce: new Uint8Array(11), ciphertext: sealed.ciphertext }, associatedData),
    ).toBeNull();
    expect(
      open(key, { nonce: sealed.nonce, ciphertext: new Uint8Array(15) }, associatedData),
    ).toBeNull();
  });

  describe("AES-GCM matches the NIST test vectors", () => {
    const vectors = [
      {
        name: "TC13 (empty plaintext)",
        key: "00".repeat(32),
        iv: "00".repeat(12),
        plaintext: "",
        aad: "",
        ciphertext: "",
        tag: "530f8afbc74536b9a963b4f1c4cb738b",
      },
      {
        name: "TC14 (one zero block)",
        key: "00".repeat(32),
        iv: "00".repeat(12),
        plaintext: "00".repeat(16),
        aad: "",
        ciphertext: "cea7403d4d606b6e074ec5d3baf39d18",
        tag: "d0d1c8a799996bf0265b98b5d48ab919",
      },
      {
        name: "TC16 (with associated data)",
        key: "feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308",
        iv: "cafebabefacedbaddecaf888",
        plaintext:
          "d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39",
        aad: "feedfacedeadbeeffeedfacedeadbeefabaddad2",
        ciphertext:
          "522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662",
        tag: "76fc6ece0f4e1768cddf8853bb2d551b",
      },
    ];

    for (const vector of vectors) {
      it(`opens ${vector.name}`, () => {
        const opened = open(
          fromHex(vector.key),
          { nonce: fromHex(vector.iv), ciphertext: fromHex(vector.ciphertext + vector.tag) },
          fromHex(vector.aad),
        );
        expect(opened).not.toBeNull();
        expect(hex(opened ?? new Uint8Array())).toBe(vector.plaintext);
      });
    }
  });
});
