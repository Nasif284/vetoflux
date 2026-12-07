import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_TTL_MS, REFRESH_TOKEN_TTL_MS } from "../../domain/session-policy.ts";
import { FakeAccessTokens } from "../../test/fakes/fake-access-tokens.ts";
import { FakeSecureTokenFactory } from "../../test/fakes/fake-secure-token-factory.ts";
import { InMemoryIdentityDb } from "../../test/fakes/in-memory-identity-db.ts";
import { SequentialIdGenerator } from "../../test/fakes/sequential-id-generator.ts";
import { MAX_USER_AGENT_LENGTH, StartSession, type ClientInfo } from "./start-session.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const USER_ID = "00000000-0000-7000-8000-0000000000aa";
const CLIENT: ClientInfo = { ip: "203.0.113.7", userAgent: "Mozilla/5.0" };

function setup() {
  const db = new InMemoryIdentityDb();
  const tokens = new FakeSecureTokenFactory();
  const accessTokens = new FakeAccessTokens();
  const ids = new SequentialIdGenerator();
  const startSession = new StartSession({ tokens, ids, accessTokens });
  const start = (client: ClientInfo = CLIENT, userId: string = USER_ID) =>
    db.run(userId, (stores) =>
      startSession.start(stores.refreshTokens, { userId, now: new Date(NOW), client }),
    );
  return { db, tokens, accessTokens, start };
}

describe("StartSession", () => {
  it("has a user agent limit of 500 characters", () => {
    expect(MAX_USER_AGENT_LENGTH).toBe(500);
  });

  it("stores the hash of the refresh token and never the raw token", async () => {
    const { db, tokens, start } = setup();
    const session = await start();

    const stored = db.refreshTokens();
    expect(stored).toHaveLength(1);
    const row = stored[0];
    expect(row?.tokenHash).toEqual(tokens.hash(session.refreshToken));
    expect(row?.userId).toBe(USER_ID);
    for (const value of Object.values(row ?? {})) {
      expect(value).not.toBe(session.refreshToken);
    }
  });

  it("uses a new family and a new token for every session", async () => {
    const { db, start } = setup();
    const first = await start();
    const second = await start();

    expect(first.refreshToken).not.toBe(second.refreshToken);
    const rows = db.refreshTokens();
    expect(rows).toHaveLength(2);
    expect(rows[0]?.familyId).not.toBe(rows[1]?.familyId);
  });

  it("expires the refresh token 14 days after now", async () => {
    const { db, start } = setup();
    const session = await start();
    const expected = new Date(NOW.getTime() + REFRESH_TOKEN_TTL_MS);
    expect(session.refreshTokenExpiresAt).toEqual(expected);
    expect(db.refreshTokens()[0]?.expiresAt).toEqual(expected);
    expect(db.refreshTokens()[0]?.createdAt).toEqual(NOW);
  });

  it("issues an access token that is valid for the user and lasts 15 minutes", async () => {
    const { accessTokens, start } = setup();
    const session = await start();
    expect(session.accessTokenExpiresAt).toEqual(new Date(NOW.getTime() + ACCESS_TOKEN_TTL_MS));
    expect(await accessTokens.verify(session.accessToken, NOW)).toEqual({
      status: "valid",
      userId: USER_ID,
    });
  });

  it("cuts a user agent longer than 500 characters to 500", async () => {
    const { db, start } = setup();
    const long = "a".repeat(MAX_USER_AGENT_LENGTH) + "TAIL";
    await start({ ip: "203.0.113.7", userAgent: long });
    expect(db.refreshTokens()[0]?.userAgent).toBe("a".repeat(MAX_USER_AGENT_LENGTH));
  });

  it("keeps a user agent of exactly 500 characters whole", async () => {
    const { db, start } = setup();
    const exact = "b".repeat(MAX_USER_AGENT_LENGTH);
    await start({ ip: null, userAgent: exact });
    expect(db.refreshTokens()[0]?.userAgent).toBe(exact);
  });

  it("stores ip and user agent as given", async () => {
    const { db, start } = setup();
    await start();
    expect(db.refreshTokens()[0]?.ip).toBe("203.0.113.7");
    expect(db.refreshTokens()[0]?.userAgent).toBe("Mozilla/5.0");
  });

  it("keeps null ip and null user agent as null", async () => {
    const { db, start } = setup();
    await start({ ip: null, userAgent: null });
    expect(db.refreshTokens()[0]?.ip).toBeNull();
    expect(db.refreshTokens()[0]?.userAgent).toBeNull();
  });
});
