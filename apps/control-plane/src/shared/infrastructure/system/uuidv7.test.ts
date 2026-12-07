import { describe, expect, it } from "vitest";
import { newUuidV7 } from "./uuidv7.ts";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("newUuidV7", () => {
  it("returns a canonical lowercase UUID with version 7 and the RFC 9562 variant", () => {
    expect(newUuidV7()).toMatch(UUID_V7);
  });

  it("returns a different value on every call", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      ids.add(newUuidV7());
    }

    expect(ids.size).toBe(1000);
  });

  it("sorts IDs generated in sequence in generation order", () => {
    const ids: string[] = [];
    for (let i = 0; i < 100; i += 1) {
      ids.push(newUuidV7());
    }

    expect([...ids].sort()).toEqual(ids);
  });

  it("starts with a millisecond timestamp close to the current time", () => {
    const before = Date.now();
    const id = newUuidV7();
    const after = Date.now();

    const timestamp = Number.parseInt(id.replaceAll("-", "").slice(0, 12), 16);

    expect(timestamp).toBeGreaterThanOrEqual(before - 5000);
    expect(timestamp).toBeLessThanOrEqual(after + 5000);
  });
});
