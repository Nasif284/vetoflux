import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_TTL_MS, REFRESH_TOKEN_TTL_MS } from "./session-policy.ts";

describe("session policy", () => {
  it("keeps access tokens valid for 15 minutes", () => {
    expect(ACCESS_TOKEN_TTL_MS).toBe(900_000);
  });

  it("keeps refresh tokens valid for 14 days from sign-in", () => {
    expect(REFRESH_TOKEN_TTL_MS).toBe(1_209_600_000);
  });
});
