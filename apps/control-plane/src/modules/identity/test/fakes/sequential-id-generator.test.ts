import { describe, expect, it } from "vitest";
import { SequentialIdGenerator } from "./sequential-id-generator.ts";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("SequentialIdGenerator", () => {
  it("makes distinct ids", () => {
    const ids = new SequentialIdGenerator();
    const seen = new Set(Array.from({ length: 100 }, () => ids.next()));
    expect(seen.size).toBe(100);
  });

  it("makes ids shaped like UUIDv7", () => {
    const ids = new SequentialIdGenerator();
    for (let i = 0; i < 20; i += 1) {
      expect(ids.next()).toMatch(UUID_V7);
    }
  });

  it("does not repeat ids across two generators' own sequences within one", () => {
    const ids = new SequentialIdGenerator();
    expect(ids.next()).not.toBe(ids.next());
  });
});
