import { describe, expect, it } from "vitest";
import { PLAIN_TEXT_NAME_MAX_LENGTH, PlainTextName } from "./plain-text-name.value-object.ts";

describe("PlainTextName", () => {
  it("turns CR, LF and tab into a space", () => {
    expect(PlainTextName.clean("Ada\r\nLovelace\tCo")).toBe("Ada Lovelace Co");
  });

  it("turns a run of several control characters into one space", () => {
    expect(PlainTextName.clean("Ada\n\n\r\t\u0000\u0007Lovelace")).toBe("Ada Lovelace");
  });

  it("turns C1 control characters into a space", () => {
    expect(PlainTextName.clean("Ada\u0085Lovelace\u009FCo")).toBe("Ada Lovelace Co");
  });

  it.each([
    ["U+061C arabic letter mark", "\u061C"],
    ["U+200E left-to-right mark", "\u200E"],
    ["U+200F right-to-left mark", "\u200F"],
    ["U+202A left-to-right embedding", "\u202A"],
    ["U+202B right-to-left embedding", "\u202B"],
    ["U+202C pop directional formatting", "\u202C"],
    ["U+202D left-to-right override", "\u202D"],
    ["U+202E right-to-left override", "\u202E"],
    ["U+2066 left-to-right isolate", "\u2066"],
    ["U+2067 right-to-left isolate", "\u2067"],
    ["U+2068 first strong isolate", "\u2068"],
    ["U+2069 pop directional isolate", "\u2069"],
  ])("turns %s into a space", (_label, character) => {
    expect(PlainTextName.clean(`Ada${character}Lovelace`)).toBe("Ada Lovelace");
  });

  it.each([
    ["U+2028 line separator", "\u2028"],
    ["U+2029 paragraph separator", "\u2029"],
    ["U+00A0 no-break space", "\u00A0"],
  ])("turns %s into a space", (_label, character) => {
    expect(PlainTextName.clean(`Ada${character}Lovelace`)).toBe("Ada Lovelace");
  });

  it("joins mixed unsafe characters in one run into a single space", () => {
    expect(PlainTextName.clean("Ada \u202E\n\u00A0\u2066 Lovelace")).toBe("Ada Lovelace");
  });

  it("trims unsafe characters from the start and the end", () => {
    expect(PlainTextName.clean("\n\u202E  Ada Lovelace \u2029\t")).toBe("Ada Lovelace");
  });

  it("returns an empty string when every character is unsafe", () => {
    expect(PlainTextName.clean("\r\n\t\u202E\u2066\u00A0\u2028")).toBe("");
  });

  it("returns an empty string for an empty input", () => {
    expect(PlainTextName.clean("")).toBe("");
  });

  it("keeps a name of exactly 100 characters whole", () => {
    const name = "a".repeat(100);
    expect(PlainTextName.clean(name)).toBe(name);
  });

  it("cuts a longer name to 100 characters", () => {
    expect(PlainTextName.clean("a".repeat(150))).toBe("a".repeat(100));
  });

  it("counts an astral character as one code point when cutting", () => {
    const cleaned = PlainTextName.clean("😀".repeat(150));
    expect(Array.from(cleaned)).toHaveLength(100);
    expect(cleaned).toBe("😀".repeat(100));
  });

  it("leaves no trailing space after the cut", () => {
    const cleaned = PlainTextName.clean(`${"a".repeat(99)}\n\u202Ebcd`);
    expect(cleaned).toBe("a".repeat(99));
  });

  it("returns an ordinary name unchanged", () => {
    expect(PlainTextName.clean("Ada Lovelace")).toBe("Ada Lovelace");
  });

  it("keeps non-Latin letters and an emoji", () => {
    expect(PlainTextName.clean("Åsa Müller 山田太郎 🚀")).toBe("Åsa Müller 山田太郎 🚀");
  });

  it("sets the maximum length to 100", () => {
    expect(PLAIN_TEXT_NAME_MAX_LENGTH).toBe(100);
  });

  it("PlainTextName.oneLine cleans like clean but does not cut at 100 code points", () => {
    expect(PlainTextName.oneLine("Ada\r\n\u202ELovelace \t")).toBe("Ada Lovelace");
    expect(Array.from(PlainTextName.oneLine("😀".repeat(150)))).toHaveLength(150);
    expect(PlainTextName.oneLine("a".repeat(600))).toBe("a".repeat(600));
    expect(PlainTextName.clean("a".repeat(600))).toBe("a".repeat(100));
    expect(PlainTextName.oneLine("")).toBe("");
  });

  it("cleanOrNull gives null for null and for a name with nothing left after cleaning", () => {
    expect(PlainTextName.cleanOrNull(null)).toBeNull();
    expect(PlainTextName.cleanOrNull("\u202E\u2066\n ")).toBeNull();
    expect(PlainTextName.cleanOrNull(" Ada\nLovelace ")).toBe("Ada Lovelace");
  });
});
