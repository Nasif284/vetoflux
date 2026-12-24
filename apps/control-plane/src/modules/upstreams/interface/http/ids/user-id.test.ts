import { describe, expect, it } from "vitest";
import { toPublicUserId } from "./user-id.ts";

const UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";

describe("toPublicUserId", () => {
  it("gives usr_ plus 32 hex characters without dashes", () => {
    expect(toPublicUserId(UUID)).toBe("usr_0193a5e17b1c7d2e8f3a4b5c6d7e8f01");
  });

  it("gives lower-case hex for an upper-case UUID", () => {
    expect(toPublicUserId(UUID.toUpperCase())).toBe("usr_0193a5e17b1c7d2e8f3a4b5c6d7e8f01");
  });
});
