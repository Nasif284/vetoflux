import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_TTL_MS } from "../../domain/session-policy.ts";
import { FakeAccessTokens } from "./fake-access-tokens.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");

describe("FakeAccessTokens", () => {
  it("issues a token that verifies as valid with the user id", async () => {
    const tokens = new FakeAccessTokens();
    const issued = await tokens.issue({ userId: "user-1", now: NOW });
    expect(await tokens.verify(issued.token, NOW)).toEqual({ status: "valid", userId: "user-1" });
  });

  it("expires 15 minutes after now", async () => {
    const tokens = new FakeAccessTokens();
    const issued = await tokens.issue({ userId: "user-1", now: NOW });
    expect(issued.expiresAt).toEqual(new Date(NOW.getTime() + ACCESS_TOKEN_TTL_MS));
  });

  it("is still valid one millisecond before expiresAt", async () => {
    const tokens = new FakeAccessTokens();
    const issued = await tokens.issue({ userId: "user-1", now: NOW });
    const check = await tokens.verify(issued.token, new Date(issued.expiresAt.getTime() - 1));
    expect(check.status).toBe("valid");
  });

  it("is expired at exactly expiresAt", async () => {
    const tokens = new FakeAccessTokens();
    const issued = await tokens.issue({ userId: "user-1", now: NOW });
    expect(await tokens.verify(issued.token, issued.expiresAt)).toEqual({ status: "expired" });
  });

  it("is expired after expiresAt", async () => {
    const tokens = new FakeAccessTokens();
    const issued = await tokens.issue({ userId: "user-1", now: NOW });
    const later = new Date(issued.expiresAt.getTime() + 1);
    expect(await tokens.verify(issued.token, later)).toEqual({ status: "expired" });
  });

  it("does not mutate the date it was given", async () => {
    const tokens = new FakeAccessTokens();
    const now = new Date(NOW);
    const issued = await tokens.issue({ userId: "user-1", now });
    issued.expiresAt.setTime(0);
    expect(now).toEqual(NOW);
  });

  it.each(["garbage", "", " ", "a.b.c", "valid", "Bearer"])(
    "treats %j as invalid without throwing",
    async (token) => {
      const tokens = new FakeAccessTokens();
      expect(await tokens.verify(token, NOW)).toEqual({ status: "invalid" });
    },
  );

  it("treats a cut-off real token as invalid", async () => {
    const tokens = new FakeAccessTokens();
    const issued = await tokens.issue({ userId: "user-1", now: NOW });
    const cut = issued.token.slice(0, Math.floor(issued.token.length / 2));
    expect(await tokens.verify(cut, NOW)).toEqual({ status: "invalid" });
  });
});
