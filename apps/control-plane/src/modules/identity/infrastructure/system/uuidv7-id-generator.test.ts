import { describe, expect, it } from "vitest";
import { UuidV7IdGenerator } from "./uuidv7-id-generator.ts";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("UuidV7IdGenerator", () => {
  const generator = new UuidV7IdGenerator();

  it("returns a canonical lowercase UUIDv7", () => {
    expect(generator.newId()).toMatch(UUID_V7);
  });

  it("returns a different id on every call", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      ids.add(generator.newId());
    }

    expect(ids.size).toBe(100);
  });
});
