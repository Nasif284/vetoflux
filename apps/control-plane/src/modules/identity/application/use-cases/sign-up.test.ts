import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ACTION_TOKEN_TTL_MS } from "../../domain/action-token.ts";
import { PlainPassword } from "../../domain/plain-password.ts";
import { FakeAccessTokens } from "../../test/fakes/fake-access-tokens.ts";
import { FakePasswordHasher } from "../../test/fakes/fake-password-hasher.ts";
import { FakeSecureTokenFactory } from "../../test/fakes/fake-secure-token-factory.ts";
import { FixedClock } from "../../test/fakes/fixed-clock.ts";
import { InMemoryIdentityDb } from "../../test/fakes/in-memory-identity-db.ts";
import { SequentialIdGenerator } from "../../test/fakes/sequential-id-generator.ts";
import { SignUp } from "./sign-up.ts";
import { StartSession, type ClientInfo } from "./start-session.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const ORIGIN = "https://app.example.com";
const CLIENT: ClientInfo = { ip: "203.0.113.7", userAgent: "Mozilla/5.0" };
const GOOD_PASSWORD = "correct horse battery";

function setup() {
  const db = new InMemoryIdentityDb();
  const hasher = new FakePasswordHasher();
  const tokens = new FakeSecureTokenFactory();
  const accessTokens = new FakeAccessTokens();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(NOW);
  const startSession = new StartSession({ tokens, ids, accessTokens });
  const signUp = new SignUp({
    db,
    hasher,
    tokens,
    ids,
    clock,
    startSession,
    dashboardOrigin: ORIGIN,
  });
  const signUpWith = (
    overrides: Partial<{ email: string; password: string; displayName: string }> = {},
  ) =>
    signUp.execute({
      email: "ada@example.com",
      password: GOOD_PASSWORD,
      displayName: "Ada",
      client: CLIENT,
      ...overrides,
    });
  return { db, hasher, tokens, accessTokens, clock, signUpWith };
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

function expectNothingStored(db: InMemoryIdentityDb): void {
  expect(db.users()).toHaveLength(0);
  expect(db.actionTokens()).toHaveLength(0);
  expect(db.refreshTokens()).toHaveLength(0);
  expect(db.outbox()).toHaveLength(0);
}

describe("SignUp", () => {
  // spec §11 use-case test 6
  it("refuses a taken email with VF_CONFLICT, in any letter case, and stores nothing new", async () => {
    const { db, signUpWith } = setup();
    await signUpWith({ email: "ada@example.com" });

    await expectDomainError(signUpWith({ email: "ADA@Example.COM" }), "VF_CONFLICT");

    expect(db.users()).toHaveLength(1);
    expect(db.actionTokens()).toHaveLength(1);
    expect(db.refreshTokens()).toHaveLength(1);
    expect(db.outbox()).toHaveLength(1);
  });

  // spec §11 use-case test 7
  it("keeps no user, token, session or email when the outbox fails, and the error propagates", async () => {
    const { db, signUpWith } = setup();
    const failure = new Error("outbox is down");
    db.failNextEnqueue(failure);

    const error = await rejectionOf(signUpWith());

    expect(error).toBe(failure);
    expectNothingStored(db);
  });

  // spec §11 use-case test 8. The other half of that test, "the outbox payload is encrypted",
  // is the Prisma outbox adapter's job and is tested in step 19 (Testcontainers).
  it("stores only the hash of the verification token, and the link carries the raw token", async () => {
    const { db, tokens, signUpWith } = setup();
    await signUpWith();

    const email = db.outbox()[0];
    const url = new URL(email?.payload.verificationUrl ?? "");
    const rawToken = url.searchParams.get("token");
    expect(rawToken).not.toBeNull();
    expect(rawToken).not.toBe("");

    const stored = db.actionTokens()[0];
    expect(stored?.tokenHash).toEqual(tokens.hash(rawToken ?? ""));
    expect(stored?.purpose).toBe("email_verify");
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
      expect(value).not.toBe(rawToken);
    }
  });

  it("queues an email_verify email to the new address with a link on the dashboard origin", async () => {
    const { db, signUpWith } = setup();
    const { user } = await signUpWith({ email: "ada@example.com" });

    expect(db.outbox()).toHaveLength(1);
    const email = db.outbox()[0];
    expect(email?.template).toBe("email_verify");
    expect(email?.toEmail.equals(user.email)).toBe(true);
    const url = new URL(email?.payload.verificationUrl ?? "");
    expect(url.origin).toBe(ORIGIN);
    expect(url.pathname).toBe("/verify-email");
    expect(url.searchParams.get("token")).not.toBeNull();
  });

  it("stores an unverified user at version 0 whose password verifies through the hasher", async () => {
    const { db, hasher, signUpWith } = setup();
    const { user } = await signUpWith();

    const stored = db.users()[0];
    expect(stored?.id).toBe(user.id);
    expect(stored?.emailVerifiedAt).toBeNull();
    expect(stored?.version).toBe(0);
    expect(stored?.passwordHash).not.toBeNull();
    expect(stored?.passwordHash).not.toContain(GOOD_PASSWORD);
    expect(
      await hasher.verify(stored?.passwordHash ?? "", PlainPassword.create(GOOD_PASSWORD)),
    ).toBe(true);
  });

  it("gives the verification token 24 hours", async () => {
    const { db, signUpWith } = setup();
    await signUpWith();
    const expected = new Date(NOW.getTime() + ACTION_TOKEN_TTL_MS.email_verify);
    expect(db.actionTokens()[0]?.expiresAt).toEqual(expected);
    expect(db.actionTokens()[0]?.userId).toBe(db.users()[0]?.id);
  });

  it("signs the user in: a valid access token and exactly one refresh token", async () => {
    const { db, accessTokens, signUpWith } = setup();
    const { user, session } = await signUpWith();

    expect(await accessTokens.verify(session.accessToken, NOW)).toEqual({
      status: "valid",
      userId: user.id,
    });
    const refreshTokens = db.refreshTokens();
    expect(refreshTokens).toHaveLength(1);
    expect(refreshTokens[0]?.userId).toBe(user.id);
  });

  it("refuses an invalid email with VF_VALIDATION_FAILED and stores nothing", async () => {
    const { db, signUpWith } = setup();
    await expectDomainError(signUpWith({ email: "not-an-email" }), "VF_VALIDATION_FAILED");
    expectNothingStored(db);
  });

  it("refuses an 11 character password with VF_VALIDATION_FAILED and stores nothing", async () => {
    const { db, signUpWith } = setup();
    await expectDomainError(signUpWith({ password: "a".repeat(11) }), "VF_VALIDATION_FAILED");
    expectNothingStored(db);
  });

  it("refuses an empty display name with VF_VALIDATION_FAILED and stores nothing", async () => {
    const { db, signUpWith } = setup();
    await expectDomainError(signUpWith({ displayName: "" }), "VF_VALIDATION_FAILED");
    expectNothingStored(db);
  });

  it("does not put the password in an error message", async () => {
    const { signUpWith } = setup();
    const tooShort = "short-pw";
    const error = await rejectionOf(signUpWith({ password: tooShort }));
    expect((error as Error).message).not.toContain(tooShort);
  });
});
