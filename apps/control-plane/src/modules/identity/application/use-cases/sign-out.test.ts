import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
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
import { SignOut } from "./sign-out.ts";
import { StartSession, type ClientInfo, type SessionTokens } from "./start-session.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const CLIENT: ClientInfo = { ip: "203.0.113.7", userAgent: "Mozilla/5.0" };

function setup() {
  const db = new InMemoryIdentityDb();
  const tokens = new FakeSecureTokenFactory();
  const accessTokens = new FakeAccessTokens();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(NOW);
  const events = new RecordingSecurityEventLog();
  const startSession = new StartSession({ tokens, ids, accessTokens });
  const refreshSession = new RefreshSession({ db, tokens, ids, clock, accessTokens, events });
  const signOutUseCase = new SignOut({ db, tokens, clock });

  const signOut = (refreshToken: string) => signOutUseCase.execute({ refreshToken });
  const refresh = (refreshToken: string) =>
    refreshSession.execute({ refreshToken, client: CLIENT });

  /** The fake has no foreign key from refresh tokens to users, so no user row is needed. */
  const signIn = (userId = "user-1"): Promise<SessionTokens> =>
    db.run(null, (stores) =>
      startSession.start(stores.refreshTokens, { userId, now: clock.now(), client: CLIENT }),
    );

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

  return { db, clock, events, signOut, refresh, signIn, rowOf, familyOf };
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

describe("SignOut", () => {
  it("sign-out with an unknown token returns VF_UNAUTHENTICATED and changes nothing", async () => {
    const { db, signOut, signIn } = setup();
    await signIn();
    const before = db.refreshTokens();

    await expectDomainError(signOut("never-issued-token"), "VF_UNAUTHENTICATED");

    expect(db.refreshTokens()).toEqual(before);
  });

  it("sign-out revokes the whole family and is idempotent", async () => {
    const { clock, signOut, signIn, refresh, familyOf } = setup();
    const first = await signIn();
    const second = await refresh(first.refreshToken);
    const firstSignOutAt = clock.now();

    await signOut(second.refreshToken);

    const family = familyOf(first.refreshToken);
    expect(family).toHaveLength(2);
    expect(family.every((row) => row.revokedAt?.getTime() === firstSignOutAt.getTime())).toBe(true);

    clock.advance(60_000);
    await expect(signOut(second.refreshToken)).resolves.toBeUndefined();

    // The second call keeps the first revokedAt.
    expect(
      familyOf(first.refreshToken).every(
        (row) => row.revokedAt?.getTime() === firstSignOutAt.getTime(),
      ),
    ).toBe(true);
  });

  it("sign-out leaves other sessions of the same user untouched", async () => {
    const { signOut, signIn, refresh, familyOf } = setup();
    const laptop = await signIn();
    const phone = await signIn();

    await signOut(laptop.refreshToken);

    expect(familyOf(phone.refreshToken).every((row) => row.revokedAt === null)).toBe(true);
    await expect(refresh(phone.refreshToken)).resolves.toBeDefined();
  });

  it("sign-out with an older rotated token revokes the whole family", async () => {
    const { signOut, signIn, refresh, familyOf, rowOf } = setup();
    const first = await signIn();
    const second = await refresh(first.refreshToken);

    await signOut(first.refreshToken);

    expect(familyOf(first.refreshToken).every((row) => row.revokedAt !== null)).toBe(true);
    expect(rowOf(second.refreshToken).revokedAt).not.toBeNull();
  });

  it("sign-out with an expired token still revokes the family and resolves", async () => {
    const { clock, signOut, signIn, familyOf } = setup();
    const session = await signIn();
    clock.set(new Date(session.refreshTokenExpiresAt.getTime() + 1000));

    await expect(signOut(session.refreshToken)).resolves.toBeUndefined();

    expect(familyOf(session.refreshToken).every((row) => row.revokedAt !== null)).toBe(true);
  });

  it("after sign-out, refresh with that token is VF_UNAUTHENTICATED (revoked, not reused) and issues nothing", async () => {
    const { db, events, signOut, signIn, refresh } = setup();
    const session = await signIn();
    await signOut(session.refreshToken);
    const before = db.refreshTokens();

    await expectDomainError(refresh(session.refreshToken), "VF_UNAUTHENTICATED");

    expect(db.refreshTokens()).toEqual(before);
    expect(events.events).toEqual([]);
  });
});
