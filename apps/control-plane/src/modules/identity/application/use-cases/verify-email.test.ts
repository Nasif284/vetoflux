import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ACTION_TOKEN_TTL_MS } from "../../domain/action-token.ts";
import { FakeAccessTokens } from "../../test/fakes/fake-access-tokens.ts";
import { FakePasswordHasher } from "../../test/fakes/fake-password-hasher.ts";
import { FakeSecureTokenFactory } from "../../test/fakes/fake-secure-token-factory.ts";
import { FixedClock } from "../../test/fakes/fixed-clock.ts";
import { InMemoryIdentityDb } from "../../test/fakes/in-memory-identity-db.ts";
import { SequentialIdGenerator } from "../../test/fakes/sequential-id-generator.ts";
import { SignUp } from "./sign-up.ts";
import { StartSession } from "./start-session.ts";
import { VerifyEmail } from "./verify-email.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const ORIGIN = "https://app.example.com";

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
  const verifyEmail = new VerifyEmail({ db, tokens, clock });

  /** Runs the real SignUp, so a real email_verify token and outbox row exist. */
  const signUpUser = async (email = "ada@example.com") => {
    const { user } = await signUp.execute({
      email,
      password: "correct horse battery",
      displayName: "Ada",
      client: { ip: "203.0.113.7", userAgent: "Mozilla/5.0" },
    });
    return user;
  };

  /** The raw token from the link in the nth queued email. */
  const emailedToken = (index = 0): string => {
    const url = new URL(db.outbox()[index]?.payload.verificationUrl ?? "");
    const raw = url.searchParams.get("token");
    if (raw === null) {
      throw new Error("no token in the emailed link");
    }
    return raw;
  };

  const snapshot = () => ({
    users: db.users().map((u) => ({ id: u.id, verifiedAt: u.emailVerifiedAt, version: u.version })),
    tokens: db.actionTokens().map((t) => ({ id: t.id, usedAt: t.usedAt })),
  });

  return { db, clock, verifyEmail, signUpUser, emailedToken, snapshot };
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

describe("VerifyEmail", () => {
  it("refuses an unknown token with VF_TOKEN_INVALID and changes nothing", async () => {
    const { verifyEmail, signUpUser, snapshot } = setup();
    await signUpUser();
    const before = snapshot();

    await expectDomainError(verifyEmail.execute({ token: "never-issued" }), "VF_TOKEN_INVALID");

    expect(snapshot()).toEqual(before);
  });

  it("refuses a used token: verifying twice with the same token fails the second time", async () => {
    const { verifyEmail, signUpUser, emailedToken } = setup();
    await signUpUser();
    const token = emailedToken();
    await verifyEmail.execute({ token });

    await expectDomainError(verifyEmail.execute({ token }), "VF_TOKEN_INVALID");
  });

  it("refuses a token at exactly its expiry and leaves the user unverified", async () => {
    const { clock, db, verifyEmail, signUpUser, emailedToken } = setup();
    await signUpUser();
    clock.advance(ACTION_TOKEN_TTL_MS.email_verify);

    await expectDomainError(verifyEmail.execute({ token: emailedToken() }), "VF_TOKEN_INVALID");

    expect(db.users()[0]?.emailVerifiedAt).toBeNull();
    expect(db.actionTokens()[0]?.usedAt).toBeNull();
  });

  it("accepts a token 1 ms before its expiry", async () => {
    const { clock, verifyEmail, signUpUser, emailedToken } = setup();
    await signUpUser();
    clock.advance(ACTION_TOKEN_TTL_MS.email_verify - 1);

    await expect(verifyEmail.execute({ token: emailedToken() })).resolves.toBeDefined();
  });

  it("refuses an older token that a resend voided", async () => {
    const { db, clock, verifyEmail, signUpUser, emailedToken } = setup();
    const user = await signUpUser();
    await db.run(user.id, (stores) =>
      stores.actionTokens.invalidateOpen(user.id, "email_verify", clock.now()),
    );

    await expectDomainError(verifyEmail.execute({ token: emailedToken() }), "VF_TOKEN_INVALID");
    expect(db.users()[0]?.emailVerifiedAt).toBeNull();
  });

  it("marks the token used and the user verified at now, and returns that time", async () => {
    const { db, clock, verifyEmail, signUpUser, emailedToken } = setup();
    const user = await signUpUser();
    clock.advance(5 * 60_000);
    const now = clock.now();

    const result = await verifyEmail.execute({ token: emailedToken() });

    expect(result).toEqual({ emailVerifiedAt: now });
    expect(db.actionTokens()[0]?.usedAt).toEqual(now);
    const stored = db.users().find((u) => u.id === user.id);
    expect(stored?.emailVerifiedAt).toEqual(now);
  });

  it("keeps nothing when the user is already verified: the token stays unused", async () => {
    const { db, clock, verifyEmail, signUpUser, emailedToken } = setup();
    const user = await signUpUser();
    // Verify the user behind the token's back, without spending the token.
    await db.run(user.id, async (stores) => {
      const found = await stores.users.findById(user.id);
      if (found === null) {
        throw new Error("user missing");
      }
      found.markEmailVerified(clock.now());
      await stores.users.update(found);
    });

    await expectDomainError(verifyEmail.execute({ token: emailedToken() }), "VF_ALREADY_VERIFIED");

    expect(db.actionTokens()[0]?.usedAt).toBeNull();
  });

  it("gives unknown, used and expired tokens the same code and message (no oracle)", async () => {
    const { verifyEmail, signUpUser, emailedToken } = setup();
    await signUpUser();
    const token = emailedToken();
    const unknown = await rejectionOf(verifyEmail.execute({ token: "never-issued" }));
    await verifyEmail.execute({ token });
    const used = await rejectionOf(verifyEmail.execute({ token }));

    const other = setup();
    await other.signUpUser();
    other.clock.advance(ACTION_TOKEN_TTL_MS.email_verify);
    const expired = await rejectionOf(other.verifyEmail.execute({ token: other.emailedToken() }));

    for (const error of [unknown, used, expired]) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_TOKEN_INVALID");
      expect((error as DomainError).message).toBe((unknown as DomainError).message);
    }
  });
});
