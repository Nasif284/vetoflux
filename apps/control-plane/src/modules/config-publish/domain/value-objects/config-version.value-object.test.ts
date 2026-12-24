import { describe, expect, it } from "vitest";
import { ConfigVersion } from "./config-version.value-object.ts";

describe("ConfigVersion", () => {
  it.each([0n, -1n])("refuses %s", (value) => {
    expect(() => ConfigVersion.create(value)).toThrow("at least 1");
  });

  it.each(["", "0", "-1", "01", "1.5", " 1", "1e3", "abc", "10000000000000000000"])(
    "refuses the text %j",
    (text) => {
      expect(() => ConfigVersion.parse(text)).toThrow("at least 1");
    },
  );

  it("keeps a version above Number.MAX_SAFE_INTEGER exact", () => {
    const text = "9007199254740993";

    expect(ConfigVersion.parse(text).toString()).toBe(text);
    expect(ConfigVersion.parse(text).value).toBe(9_007_199_254_740_993n);
  });

  it("compares by number, not by text", () => {
    const nine = ConfigVersion.create(9n);
    const ten = ConfigVersion.create(10n);

    expect(ten.isHigherThan(nine)).toBe(true);
    expect(nine.isHigherThan(ten)).toBe(false);
    expect(ten.isHigherThan(ten)).toBe(false);
    expect(ten.equals(ConfigVersion.parse("10"))).toBe(true);
    expect(ten.equals(nine)).toBe(false);
  });
});
