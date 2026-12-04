import { describe, expect, it } from "vitest";
import { UuidV7IdGenerator } from "./uuidv7-id-generator.ts";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("UuidV7IdGenerator", () => {
  it("makes a lowercase RFC 9562 version 7 UUID", () => {
    expect(new UuidV7IdGenerator().next()).toMatch(UUID_V7);
  });

  it("never repeats an ID across 1000 calls", () => {
    const generator = new UuidV7IdGenerator();
    const ids = Array.from({ length: 1000 }, () => generator.next());
    expect(new Set(ids).size).toBe(1000);
  });

  it("sorts IDs in the order they were made", () => {
    const generator = new UuidV7IdGenerator();
    const ids = Array.from({ length: 1000 }, () => generator.next());
    expect(ids).toEqual([...ids].sort());
  });
});
