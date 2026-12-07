import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_TTL_MS, REFRESH_TOKEN_TTL_MS } from "../../domain/session-policy.ts";
import { FakeAccessTokens } from "../../test/fakes/fake-access-tokens.ts";
import { FakeSecureTokenFactory } from "../../test/fakes/fake-secure-token-factory.ts";
import { FixedClock } from "../../test/fakes/fixed-clock.ts";
import {
  InMemoryIdentityDb,
  type StoredRefreshToken,
} from "../../test/fakes/in-memory-identity-db.ts";
import { RecordingSecurityEventLog } from "../../test/fakes/recording-security-event-log.ts";
import { SequentialIdGenerator } from "../../test/fakes/sequential-id-generator.ts";
import { RefreshSession } from "./refresh-session.ts";
import {
  MAX_USER_AGENT_LENGTH,
  StartSession,
  type ClientInfo,
  type SessionTokens,
} from "./start-session.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const USER_ID = "user-1";
const SIGN_IN_CLIENT: ClientInfo = { ip: "203.0.113.7", userAgent: "Mozilla/5.0" };
const REFRESH_CLIENT: ClientInfo = { ip: "198.51.100.9", userAgent: "Firefox/200" };

function setup() {
  const db = new InMemoryIdentityDb();
  const tokens = new FakeSecureTokenFactory();
  const accessTokens = new FakeAccessTokens();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(NOW);
  const events = new RecordingSecurityEventLog();
  const startSession = new StartSession({ tokens, ids, accessTokens });
  const refreshSession = new RefreshSession({ db, tokens, ids, clock, accessTokens, events });

  const refresh = (refreshToken: string, client: ClientInfo = REFRESH_CLIENT) =>
    refreshSession.execute({ refreshToken, client });

  /**
   * Starts a new session (a new token family). The fake has no foreign key from refresh tokens
   * to users, so no user row is needed.
   */
  const signIn = (userId: string = USER_ID): Promise<SessionTokens> =>
    db.run(null, (stores) =>
      startSession.start(stores.refreshTokens, {
        userId,
        now: clock.now(),
        client: SIGN_IN_CLIENT,
      }),
    );

  /** The stored row for a raw token. */
  function rowOf(token: string): StoredRefreshToken {
    const hash = tokens.hash(token);
    const row = db
      .refreshTokens()
      .find((stored) => stored.tokenHash.every((byte, index) => byte === hash[index]));
    if (row === undefined) {
      throw new Error("no stored row for that token");
    }
    return row;
  }

  const familyOf = (token: string): StoredRefreshToken[] => {
    const familyId = rowOf(token).familyId;
    return db.refreshTokens().filter((stored) => stored.familyId === familyId);
  };

  /** Revokes a token's family directly, as a sign-out would. */
  const revokeFamilyOf = (token: string): Promise<void> =>
    db.run(null, (stores) => stores.refreshTokens.revokeFamily(rowOf(token).familyId, clock.now()));

  return { db, clock, events, accessTokens, refresh, signIn, rowOf, familyOf, revokeFamilyOf };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

async function expectDomainError(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await rejectionOf(promise);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
}

describe("RefreshSession: refusals", () => {
  it("refresh with a revoked token returns VF_UNAUTHENTICATED and issues nothing", async () => {
    const { db, events, refresh, signIn, revokeFamilyOf } = setup();
    const session = await signIn();
    await revokeFamilyOf(session.refreshToken);
    const before = db.refreshTokens();

    await expectDomainError(refresh(session.refreshToken), "VF_UNAUTHENTICATED");

    expect(db.refreshTokens()).toEqual(before);
    expect(events.events).toEqual([]);
  });

  it("refresh with an expired token returns VF_UNAUTHENTICATED and issues nothing", async () => {
    const { db, clock, events, accessTokens, refresh, signIn } = setup();
    const session = await signIn();
    clock.advance(REFRESH_TOKEN_TTL_MS + 1000);
    const before = db.refreshTokens();

    await expectDomainError(refresh(session.refreshToken), "VF_UNAUTHENTICATED");

    expect(db.refreshTokens()).toEqual(before);
    expect(db.refreshTokens().every((row) => row.revokedAt === null)).toBe(true);
    expect(events.events).toEqual([]);
    // Only the sign-in's access token exists: no second one was issued.
    await expect(accessTokens.verify("fake-access-2", clock.now())).resolves.toEqual({
      status: "invalid",
    });
  });

  it("refresh with a token at exactly its expiry is refused", async () => {
    const { clock, refresh, signIn } = setup();
    const session = await signIn();
    clock.set(session.refreshTokenExpiresAt);

    await expectDomainError(refresh(session.refreshToken), "VF_UNAUTHENTICATED");
  });

  it("refresh with a token one millisecond before its expiry still works", async () => {
    const { clock, refresh, signIn } = setup();
    const session = await signIn();
    clock.set(new Date(session.refreshTokenExpiresAt.getTime() - 1));

    await expect(refresh(session.refreshToken)).resolves.toBeDefined();
  });

  it("refresh with an unknown token returns VF_UNAUTHENTICATED and changes nothing", async () => {
    const { db, events, refresh, signIn } = setup();
    await signIn();
    const before = db.refreshTokens();

    await expectDomainError(refresh("never-issued-token"), "VF_UNAUTHENTICATED");

    expect(db.refreshTokens()).toEqual(before);
    expect(events.events).toEqual([]);
  });
});

describe("RefreshSession: reuse detection", () => {
  it("refresh with a rotated token revokes every token in the family and returns VF_REFRESH_REUSED", async () => {
    const { clock, refresh, signIn, rowOf, familyOf } = setup();
    const session = await signIn();
    const rotated = await refresh(session.refreshToken);
    clock.advance(1000);

    await expectDomainError(refresh(session.refreshToken), "VF_REFRESH_REUSED");

    // The revocation is kept even though the call threw.
    const family = familyOf(session.refreshToken);
    expect(family).toHaveLength(2);
    expect(family.every((row) => row.revokedAt?.getTime() === clock.now().getTime())).toBe(true);
    expect(rowOf(rotated.refreshToken).revokedAt).not.toBeNull();
    await expectDomainError(refresh(rotated.refreshToken), "VF_UNAUTHENTICATED");
  });

  it("logs refreshReuseDetected with the user and family IDs only", async () => {
    const { events, refresh, signIn, rowOf } = setup();
    const session = await signIn();
    await refresh(session.refreshToken);
    await rejectionOf(refresh(session.refreshToken));

    expect(events.events).toEqual([
      {
        type: "refreshReuseDetected",
        userId: USER_ID,
        familyId: rowOf(session.refreshToken).familyId,
      },
    ]);
  });

  it("reuse of a rotated token that is also expired still revokes the family", async () => {
    const { clock, refresh, signIn, familyOf } = setup();
    const session = await signIn();
    await refresh(session.refreshToken);
    clock.advance(REFRESH_TOKEN_TTL_MS + 1000);

    await expectDomainError(refresh(session.refreshToken), "VF_REFRESH_REUSED");

    expect(familyOf(session.refreshToken).every((row) => row.revokedAt !== null)).toBe(true);
  });

  it("reuse of a rotated token that is also revoked still returns VF_REFRESH_REUSED and logs it", async () => {
    const { events, refresh, signIn, revokeFamilyOf } = setup();
    const session = await signIn();
    await refresh(session.refreshToken);
    await revokeFamilyOf(session.refreshToken);

    await expectDomainError(refresh(session.refreshToken), "VF_REFRESH_REUSED");

    expect(events.events.map((event) => event.type)).toEqual(["refreshReuseDetected"]);
  });

  it("reuse leaves another session of the same user untouched", async () => {
    const { refresh, signIn, familyOf } = setup();
    const laptop = await signIn();
    const phone = await signIn();
    await refresh(laptop.refreshToken);
    await rejectionOf(refresh(laptop.refreshToken));

    expect(familyOf(phone.refreshToken).every((row) => row.revokedAt === null)).toBe(true);
    await expect(refresh(phone.refreshToken)).resolves.toBeDefined();
  });

  it("presenting the first token after two rotations revokes all three tokens of the family", async () => {
    const { clock, refresh, signIn, familyOf } = setup();
    const first = await signIn();
    const second = await refresh(first.refreshToken);
    await refresh(second.refreshToken);
    clock.advance(5000);

    await expectDomainError(refresh(first.refreshToken), "VF_REFRESH_REUSED");

    const family = familyOf(first.refreshToken);
    expect(family).toHaveLength(3);
    expect(family.every((row) => row.revokedAt !== null)).toBe(true);
  });

  it("two concurrent refreshes with one token: one succeeds, the other is reuse, the family is revoked", async () => {
    const { events, refresh, signIn, familyOf } = setup();
    const session = await signIn();

    // Both calls start before either finishes.
    const results = await Promise.allSettled([
      refresh(session.refreshToken),
      refresh(session.refreshToken),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason: unknown = rejected[0]?.reason;
    expect(reason).toBeInstanceOf(DomainError);
    expect((reason as DomainError).code).toBe("VF_REFRESH_REUSED");

    // The successor the winner just received is revoked too.
    const family = familyOf(session.refreshToken);
    expect(family).toHaveLength(2);
    expect(family.every((row) => row.revokedAt !== null)).toBe(true);
    expect(events.events.map((event) => event.type)).toEqual(["refreshReuseDetected"]);
  });
});

describe("RefreshSession: rotation", () => {
  it("refresh rotates: the old token gets replaced_by_id, the new one shares family_id", async () => {
    const { db, refresh, signIn, rowOf } = setup();
    const session = await signIn();

    const rotated = await refresh(session.refreshToken);

    const oldRow = rowOf(session.refreshToken);
    const newRow = rowOf(rotated.refreshToken);
    expect(db.refreshTokens()).toHaveLength(2);
    expect(oldRow.replacedById).toBe(newRow.id);
    expect(newRow.id).not.toBe(oldRow.id);
    expect(newRow.familyId).toBe(oldRow.familyId);
    expect(newRow.userId).toBe(USER_ID);
    expect(newRow.replacedById).toBeNull();
    expect(newRow.revokedAt).toBeNull();
    expect(oldRow.revokedAt).toBeNull();
  });

  it("returns a new refresh token and a 15 minute access token", async () => {
    const { clock, accessTokens, refresh, signIn } = setup();
    const session = await signIn();
    clock.advance(60_000);

    const rotated = await refresh(session.refreshToken);

    expect(rotated.refreshToken).not.toBe(session.refreshToken);
    expect(rotated.accessTokenExpiresAt.getTime()).toBe(
      clock.now().getTime() + ACCESS_TOKEN_TTL_MS,
    );
    await expect(accessTokens.verify(rotated.accessToken, clock.now())).resolves.toEqual({
      status: "valid",
      userId: USER_ID,
    });
  });

  it("never extends the session: the successor expires when the original did", async () => {
    const { clock, refresh, signIn, rowOf } = setup();
    const session = await signIn();
    clock.advance(3 * 24 * 60 * 60 * 1000);

    const rotated = await refresh(session.refreshToken);

    expect(rotated.refreshTokenExpiresAt.getTime()).toBe(session.refreshTokenExpiresAt.getTime());
    expect(rowOf(rotated.refreshToken).expiresAt.getTime()).toBe(
      rowOf(session.refreshToken).expiresAt.getTime(),
    );
  });

  it("stores only the hash of the new token, with the client's ip and user agent", async () => {
    const { db, refresh, signIn, rowOf } = setup();
    const session = await signIn();

    const rotated = await refresh(session.refreshToken);

    const row = rowOf(rotated.refreshToken);
    expect(row.ip).toBe(REFRESH_CLIENT.ip);
    expect(row.userAgent).toBe(REFRESH_CLIENT.userAgent);
    expect(row.tokenHash).toHaveLength(32);
    expect(JSON.stringify(db.refreshTokens())).not.toContain(rotated.refreshToken);
  });

  it("cuts a very long user agent to the column limit instead of refusing", async () => {
    const { refresh, signIn, rowOf } = setup();
    const session = await signIn();

    const rotated = await refresh(session.refreshToken, {
      ip: null,
      userAgent: "x".repeat(MAX_USER_AGENT_LENGTH + 100),
    });

    const row = rowOf(rotated.refreshToken);
    expect(row.userAgent).toBe("x".repeat(MAX_USER_AGENT_LENGTH));
    expect(row.ip).toBeNull();
  });

  it("after rotation the new token works and the old one is reuse", async () => {
    const { refresh, signIn } = setup();
    const session = await signIn();
    const rotated = await refresh(session.refreshToken);

    await expect(refresh(rotated.refreshToken)).resolves.toBeDefined();
    await expectDomainError(refresh(session.refreshToken), "VF_REFRESH_REUSED");
  });
});

describe("RefreshSession: nothing sensitive in events or errors", () => {
  it("no event and no error message contains a raw refresh token", async () => {
    const { events, refresh, signIn } = setup();
    const session = await signIn();
    const rotated = await refresh(session.refreshToken);
    const reuseError = await rejectionOf(refresh(session.refreshToken));
    const revokedError = await rejectionOf(refresh(rotated.refreshToken));
    const unknownError = await rejectionOf(refresh("some-unknown-token-value"));

    const logged = JSON.stringify(events.events);
    const presented = [session.refreshToken, rotated.refreshToken, "some-unknown-token-value"];
    for (const presentedToken of presented) {
      expect(logged).not.toContain(presentedToken);
      for (const error of [reuseError, revokedError, unknownError]) {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).message).not.toContain(presentedToken);
      }
    }
  });
});
