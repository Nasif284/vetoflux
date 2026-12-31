import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { bodyTimeMs, readBody } from "./request-body.ts";

const KIB = 1024;
const MIB = 1024 * KIB;

function reading(declaredBytes: number, options: { fits?: number; maxMs?: number } = {}) {
  const stream = new PassThrough();
  const taken: number[] = [];
  const { fits = Infinity, maxMs = 5_000 } = options;
  const body = readBody(stream, {
    declaredBytes,
    maxMs,
    takeBytes: (bytes) => {
      taken.push(bytes);
      return taken.length <= fits;
    },
  });
  return { stream, taken, body };
}

describe("readBody", () => {
  it("puts one-byte pieces together", async () => {
    const text = "0123456789".repeat(10 * KIB);
    const { stream, body } = reading(text.length);

    for (const character of text) {
      stream.write(character);
    }
    stream.end();

    expect((await body).toString("utf8")).toBe(text);
  });

  it("counts in few steps, never less than arrived and never more than declared", async () => {
    const { stream, taken, body } = reading(3 * MIB);

    for (let piece = 0; piece < 3 * KIB; piece += 1) {
      stream.write(Buffer.alloc(KIB));
    }
    stream.end();

    expect(await body).toHaveLength(3 * MIB);
    expect(taken.length).toBeLessThan(10);
    expect(taken.reduce((sum, bytes) => sum + bytes, 0)).toBe(3 * MIB);
  });

  it("reads an empty body", async () => {
    const { stream, taken, body } = reading(0);

    stream.end();

    expect(await body).toHaveLength(0);
    expect(taken).toEqual([]);
  });

  it("refuses the body as soon as more bytes do not fit", async () => {
    const { stream, body } = reading(MIB, { fits: 1 });

    stream.write(Buffer.alloc(64 * KIB));
    stream.write(Buffer.alloc(1));

    await expect(body).rejects.toMatchObject({ code: "VF_GATEWAY_UNAVAILABLE" });
  });

  it("cuts off a body that is not complete in time", async () => {
    const { stream, body } = reading(100, { maxMs: 30 });
    stream.write("x");

    await expect(body).rejects.toMatchObject({ code: "VF_VALIDATION_FAILED" });
    expect(stream.destroyed).toBe(true);
  });

  it("rejects when the client leaves, and leaves no timer behind", async () => {
    vi.useFakeTimers();
    const { stream, body } = reading(100);
    stream.write("x");

    stream.destroy();

    await expect(body).rejects.toMatchObject({ code: "VF_VALIDATION_FAILED" });
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});

it.each([
  [100, 5_001],
  [256 * KIB, 6_000],
  [4 * MIB, 21_000],
])("gives a body of %i bytes %i ms", (bytes, ms) => {
  expect(bodyTimeMs(bytes)).toBe(ms);
});
