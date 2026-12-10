import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "./cursor.ts";

const ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";

function failureOf(work: () => unknown): DomainError {
  try {
    work();
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected the call to throw");
}

describe("decodeCursor", () => {
  it.each([
    ["an empty string", ""],
    ["a character outside base64url", "not-a-cursor!"],
    ["a space", "abc def"],
    ["padding", `${Buffer.from(ID).toString("base64url")}=`],
    ["text that is not a UUID", Buffer.from("hello").toString("base64url")],
    ["an uppercase UUID", Buffer.from(ID.toUpperCase()).toString("base64url")],
    ["a UUID without dashes", Buffer.from(ID.replaceAll("-", "")).toString("base64url")],
    ["a ws_ prefixed id", Buffer.from(`ws_${ID}`).toString("base64url")],
    ["more than 64 characters", "A".repeat(65)],
    ["the raw UUID, not encoded", ID],
  ])("rejects %s with VF_VALIDATION_FAILED on the cursor field", (_name, cursor) => {
    const error = failureOf(() => decodeCursor(cursor));

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(error.details).toEqual([{ field: "cursor", rule: "cursor" }]);
  });

  it("gives back the UUID that encodeCursor was given", () => {
    expect(decodeCursor(encodeCursor(ID))).toBe(ID);
  });
});

describe("encodeCursor", () => {
  it("is the base64url of the UUID text, without padding", () => {
    const cursor = encodeCursor(ID);

    expect(cursor).toBe(Buffer.from(ID, "utf8").toString("base64url"));
    expect(cursor).not.toContain("=");
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});
