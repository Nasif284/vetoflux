import { inspect } from "node:util";
import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { redisAnswer } from "./redis-answer.ts";

const MARKER = "argument-marker";

describe("redisAnswer", () => {
  it("fails closed and keeps the message but not the command arguments", async () => {
    const failure = Object.assign(new Error("Command timed out"), {
      command: { name: "hmget", args: [MARKER] },
    });

    const error = await redisAnswer(() => Promise.reject(failure)).catch((e: unknown) => e);

    expect(error).toMatchObject({
      code: ErrorCodes.GATEWAY_UNAVAILABLE,
      cause: { message: "Command timed out" },
    });
    expect(inspect(error, { depth: 10 })).not.toContain(MARKER);
  });

  it("says nothing about a thrown value that is not an error", async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the case under test
    const error = await redisAnswer(() => Promise.reject(MARKER)).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE });
    expect(inspect(error, { depth: 10 })).not.toContain(MARKER);
  });

  it("gives the reply back", async () => {
    await expect(redisAnswer(() => Promise.resolve("PONG"))).resolves.toBe("PONG");
  });
});
