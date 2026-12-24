import { describe, expect, it } from "vitest";
import { BundleHash } from "./bundle-hash.value-object.ts";

describe("BundleHash", () => {
  it.each([0, 31, 33])("refuses %i bytes", (length) => {
    expect(() => BundleHash.create(new Uint8Array(length))).toThrow("32 bytes");
  });

  it.each(["", "ab", "g".repeat(64), "A".repeat(64), "a".repeat(63), `${"a".repeat(64)}\n`])(
    "refuses the text %j",
    (text) => {
      expect(() => BundleHash.fromHex(text)).toThrow("32 bytes");
    },
  );

  it("round-trips through lower-case hex", () => {
    const hash = BundleHash.create(new Uint8Array(32).fill(0xab));

    expect(hash.toHex()).toBe("ab".repeat(32));
    expect(BundleHash.fromHex(hash.toHex()).toBytes()).toEqual(hash.toBytes());
  });

  it("does not change when the caller changes its bytes", () => {
    const bytes = new Uint8Array(32).fill(1);
    const hash = BundleHash.create(bytes);

    bytes.fill(2);
    hash.toBytes().fill(3);

    expect(hash.toHex()).toBe("01".repeat(32));
  });
});
