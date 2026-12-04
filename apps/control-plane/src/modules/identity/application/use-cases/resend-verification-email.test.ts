import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ACTION_TOKEN_TTL_MS } from "../../domain/action-token.ts";
import { FakeAccessTokens } from "../../test/fakes/fake-access-tokens.ts";
import { FakePasswordHasher } from "../../test/fakes/fake-password-hasher.ts";
import { FakeSecureTokenFactory } from "../../test/fakes/fake-secure-token-factory.ts";
import { FixedClock } from "../../test/fakes/fixed-clock.ts";
import { InMemoryIdentityDb } from "../../test/fakes/in-memory-identity-db.ts";
import { SequentialIdGenerator } from "../../test/fakes/sequential-id-generator.ts";
import { ResendVerificationEmail } from "./resend-verification-email.ts";
import { SignUp } from "./sign-up.ts";
import { StartSession } from "./start-session.ts";
import { VerifyEmail } from "./verify-email.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const ORIGIN = "https://app.example.com";
const HOUR_MS = 3_600_000;

function setup() {
  const db = new InMemoryIdentityDb();
  const tokens = new FakeSecureTokenFactory();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(NOW);
  const startSession = new StartSession({ tokens, ids, accessTokens: new FakeAccessTokens() });
  const signUp = new SignUp({
    db,
    hasher: new FakePasswordHasher(),
    tokens,
    ids,
    clock,
    startSession,
    dashboardOrigin: ORIGIN,
  });
  const resendUseCase = new ResendVerificationEmail({
    db,
    tokens,
    ids,
    clock,
    dashboardOrigin: ORIGIN,
  });
  const verifyEmail = new VerifyEmail({ db, tokens, clock });

  const signUpUser = async () => {
    const { user } = await signUp.execute({
      email: "ada@example.com",
      password: "correct horse battery",
      displayName: "Ada",
      client: { ip: "203.0.113.7", userAgent: "Mozilla/5.0" },
    });
    return user;
  };
  const resend = (userId: string) => resendUseCase.execute({ userId });

  const emailedToken = (index: number): string => {
    const url = new URL(db.outbox()[index]?.payload.verificationUrl ?? "");
    const raw = url.searchParams.get("token");
    if (raw === null) {
      throw new Error("no token in the emailed link");
    }
    return raw;
  };

  const counts = () => ({ tokens: db.actionTokens().length, outbox: db.outbox().length });

  return { db, tokens, clock, signUpUser, resend, verifyEmail, emailedToken, counts };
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

describe("ResendVerificationEmail", () => {
  it("refuses a verified user with VF_ALREADY_VERIFIED and writes nothing", async () => {
    const { db, clock, resend, signUpUser, counts } = setup();
    const user = await signUpUser();
    await db.run(user.id, async (stores) => {
      const found = await stores.users.findById(user.id);
      if (found === null) {
        throw new Error("user missing");
      }
      found.markEmailVerified(clock.now());
      await stores.users.update(found);
    });
    const before = counts();

    await expectDomainError(resend(user.id), "VF_ALREADY_VERIFIED");

    expect(counts()).toEqual(before);
  });

  it("refuses an unknown user with VF_UNAUTHENTICATED and writes nothing", async () => {
    const { resend, counts } = setup();

    await expectDomainError(resend("no-such-user"), "VF_UNAUTHENTICATED");

    expect(counts()).toEqual({ tokens: 0, outbox: 0 });
  });

  // spec Q12: the sign-up email counts toward the 3 per hour.
  it("allows two resends after sign-up and refuses the third with VF_RATE_LIMITED", async () => {
    const { resend, signUpUser, counts } = setup();
    const user = await signUpUser();
    await resend(user.id);
    await resend(user.id);
    const before = counts();
    expect(before).toEqual({ tokens: 3, outbox: 3 });

    await expectDomainError(resend(user.id), "VF_RATE_LIMITED");

    expect(counts()).toEqual(before);
  });

  it("counts tokens created at or after now - 1 hour: the oldest falls out 1 ms later", async () => {
    const { clock, resend, signUpUser, counts } = setup();
    const user = await signUpUser();
    clock.advance(10 * 60_000);
    await resend(user.id);
    clock.advance(10 * 60_000);
    await resend(user.id);

    // Exactly one hour after sign-up: the sign-up token still counts.
    clock.set(new Date(NOW.getTime() + HOUR_MS));
    await expectDomainError(resend(user.id), "VF_RATE_LIMITED");
    expect(counts().tokens).toBe(3);

    // 1 ms later it no longer counts.
    clock.advance(1);
    await expect(resend(user.id)).resolves.toBeUndefined();
    expect(counts().tokens).toBe(4);
  });

  it("voids older unused tokens: the old link fails and the new link works", async () => {
    const { db, clock, resend, verifyEmail, signUpUser, emailedToken } = setup();
    const user = await signUpUser();
    clock.advance(60_000);
    const now = clock.now();

    await resend(user.id);

    expect(db.actionTokens()[0]?.usedAt).toEqual(now);
    await expectDomainError(verifyEmail.execute({ token: emailedToken(0) }), "VF_TOKEN_INVALID");
    await expect(verifyEmail.execute({ token: emailedToken(1) })).resolves.toEqual({
      emailVerifiedAt: now,
    });
  });

  it("stores only the hash of the new token, valid for 24 hours", async () => {
    const { db, tokens, clock, resend, signUpUser, emailedToken } = setup();
    const user = await signUpUser();
    clock.advance(60_000);
    const now = clock.now();

    await resend(user.id);

    const raw = emailedToken(1);
    const stored = db.actionTokens()[1];
    expect(stored?.purpose).toBe("email_verify");
    expect(stored?.userId).toBe(user.id);
    expect(stored?.tokenHash).toEqual(tokens.hash(raw));
    expect(stored?.expiresAt).toEqual(new Date(now.getTime() + ACTION_TOKEN_TTL_MS.email_verify));
    expect(stored?.usedAt).toBeNull();
    const fields = [
      stored?.id,
      stored?.userId,
      stored?.purpose,
      stored?.tokenHash,
      stored?.expiresAt,
      stored?.usedAt,
      stored?.createdAt,
    ];
    for (const value of fields) {
      expect(value).not.toBe(raw);
    }
  });

  it("queues one email_verify email to the user with a link on the dashboard origin", async () => {
    const { db, resend, signUpUser, emailedToken } = setup();
    const user = await signUpUser();

    await resend(user.id);

    expect(db.outbox()).toHaveLength(2);
    const email = db.outbox()[1];
    expect(email?.template).toBe("email_verify");
    expect(email?.toEmail.equals(user.email)).toBe(true);
    const url = `${ORIGIN}/verify-email?token=${encodeURIComponent(emailedToken(1))}`;
    expect(email?.payload.verificationUrl).toBe(url);
  });

  it("keeps nothing when the outbox fails: older tokens stay unused and no new token exists", async () => {
    const { db, resend, signUpUser } = setup();
    const user = await signUpUser();
    const failure = new Error("outbox is down");
    db.failNextEnqueue(failure);

    const error = await rejectionOf(resend(user.id));

    expect(error).toBe(failure);
    expect(db.actionTokens()).toHaveLength(1);
    expect(db.actionTokens()[0]?.usedAt).toBeNull();
    expect(db.outbox()).toHaveLength(1);
  });
});
