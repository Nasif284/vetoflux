import { describe, it, expect } from "vitest";
import { LocalKeyEncryptionKey } from "./local-key-encryption-key.ts";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

const flipBit = (bytes: Uint8Array, index: number): Uint8Array => {
  const copy = new Uint8Array(bytes);
  copy[index] = (copy[index] ?? 0) ^ 0x01;
  return copy;
};

const makeKey = (fill: number): Uint8Array => new Uint8Array(32).fill(fill);
const dataKey = new Uint8Array(32).map((_, index) => index + 1);
const context = "workspace-1|credential-9";

describe("LocalKeyEncryptionKey", () => {
  it.each([
    ["a 31-byte key", "local-1", new Uint8Array(31).fill(5)],
    ["a 33-byte key", "local-1", new Uint8Array(33).fill(5)],
    ["an empty id", "", makeKey(5)],
  ])("LocalKeyEncryptionKey refuses %s when built, not on the first wrap", (_label, id, key) => {
    expect(() => new LocalKeyEncryptionKey(id, key)).toThrow();
  });

  it("LocalKeyEncryptionKey wraps a 32-byte DEK into 60 bytes and unwraps it with the same context", async () => {
    const kek = new LocalKeyEncryptionKey("local-1", makeKey(5));
    expect(kek.id).toBe("local-1");

    const wrapped = await kek.wrap(dataKey, context);
    expect(wrapped.length).toBe(60);

    const unwrapped = await kek.unwrap(wrapped, context);
    expect(unwrapped).not.toBeNull();
    expect(hex(unwrapped ?? new Uint8Array())).toBe(hex(dataKey));
  });

  it("LocalKeyEncryptionKey.unwrap returns null for a wrong context, a flipped bit, a short blob, or another key", async () => {
    const kek = new LocalKeyEncryptionKey("local-1", makeKey(5));
    const wrapped = await kek.wrap(dataKey, context);

    expect(await kek.unwrap(wrapped, `${context}x`)).toBeNull();
    expect(await kek.unwrap(flipBit(wrapped, 0), context)).toBeNull();
    expect(await kek.unwrap(flipBit(wrapped, 30), context)).toBeNull();
    expect(await kek.unwrap(flipBit(wrapped, wrapped.length - 1), context)).toBeNull();
    expect(await kek.unwrap(wrapped.subarray(0, 59), context)).toBeNull();
    expect(await kek.unwrap(new Uint8Array(0), context)).toBeNull();
    expect(await kek.unwrap(new Uint8Array(27), context)).toBeNull();

    const other = new LocalKeyEncryptionKey("local-2", makeKey(6));
    expect(await other.unwrap(wrapped, context)).toBeNull();

    const untouched = await kek.unwrap(wrapped, context);
    expect(hex(untouched ?? new Uint8Array())).toBe(hex(dataKey));
  });

  it("LocalKeyEncryptionKey does not expose its key bytes", async () => {
    const keyBytes = makeKey(9);
    const kek = new LocalKeyEncryptionKey("local-1", keyBytes);
    const wrapped = await kek.wrap(dataKey, context);

    keyBytes.fill(0);

    const unwrapped = await kek.unwrap(wrapped, context);
    expect(hex(unwrapped ?? new Uint8Array())).toBe(hex(dataKey));
    const again = await kek.wrap(dataKey, context);
    expect(hex((await kek.unwrap(again, context)) ?? new Uint8Array())).toBe(hex(dataKey));

    const json = JSON.stringify(kek);
    expect(json).not.toContain(hex(makeKey(9)));
    expect(json).not.toContain(Buffer.from(makeKey(9)).toString("base64"));
    expect(json).not.toContain("0909090909");
    expect(Object.keys(kek)).toEqual(["id"]);
  });
});
