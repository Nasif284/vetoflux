import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeAccessTokens } from "../../test/fakes/fake-access-tokens.ts";
import { FixedClock } from "../../test/fakes/fixed-clock.ts";
import type { AccessTokenCheck, AccessTokenVerifier } from "../ports/access-tokens.ts";
import { AuthenticateAccessToken } from "./authenticate-access-token.ts";

const NOW = new Date("2026-12-03T10:00:00.000Z");

function setup() {
  const accessTokens = new FakeAccessTokens();
  const clock = new FixedClock(NOW);
  const useCase = new AuthenticateAccessToken({ verifier: accessTokens, clock });

  const authenticate = (accessToken: string) => useCase.execute({ accessToken });
  const issue = (userId = "user-1") => accessTokens.issue({ userId, now: clock.now() });

  return { accessTokens, clock, authenticate, issue };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

async function expectDomainError(promise: Promise<unknown>, code: string): Promise<DomainError> {
  const error = await rejectionOf(promise);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe(code);
  return error as DomainError;
}

describe("AuthenticateAccessToken", () => {
  it("a token that was never issued is VF_UNAUTHENTICATED", async () => {
    const { authenticate } = setup();
    await expectDomainError(authenticate("never-issued-token"), "VF_UNAUTHENTICATED");
  });

  it("an empty token is VF_UNAUTHENTICATED", async () => {
    const { authenticate } = setup();
    await expectDomainError(authenticate(""), "VF_UNAUTHENTICATED");
  });

  it("a token at exactly its expiry is VF_TOKEN_EXPIRED", async () => {
    const { clock, authenticate, issue } = setup();
    const issued = await issue();
    clock.set(issued.expiresAt);

    await expectDomainError(authenticate(issued.token), "VF_TOKEN_EXPIRED");
  });

  it("a token one millisecond before its expiry is still accepted", async () => {
    const { clock, authenticate, issue } = setup();
    const issued = await issue("user-7");
    clock.set(new Date(issued.expiresAt.getTime() - 1));

    await expect(authenticate(issued.token)).resolves.toEqual({ userId: "user-7" });
  });

  it("a valid token returns the user id it was issued for", async () => {
    const { authenticate, issue } = setup();
    const issued = await issue("user-42");

    await expect(authenticate(issued.token)).resolves.toEqual({ userId: "user-42" });
  });

  it("asks the verifier using the clock's now", async () => {
    const calls: { token: string; now: Date }[] = [];
    const verifier: AccessTokenVerifier = {
      verify(token: string, now: Date): Promise<AccessTokenCheck> {
        calls.push({ token, now });
        return Promise.resolve({ status: "valid", userId: "user-1" });
      },
    };
    const clock = new FixedClock(NOW);
    const useCase = new AuthenticateAccessToken({ verifier, clock });

    await useCase.execute({ accessToken: "some-token" });
    clock.advance(5000);
    await useCase.execute({ accessToken: "other-token" });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.token).toBe("some-token");
    expect(calls[0]?.now).toEqual(NOW);
    expect(calls[1]?.now).toEqual(new Date(NOW.getTime() + 5000));
  });

  it("an unknown token and a forged token give the same code and message", async () => {
    const { authenticate, issue } = setup();
    const issued = await issue();
    const forged = `${issued.token}x`;

    const unknown = await expectDomainError(authenticate("never-issued-token"), "VF_UNAUTHENTICATED");
    const tampered = await expectDomainError(authenticate(forged), "VF_UNAUTHENTICATED");

    expect(tampered.message).toBe(unknown.message);
  });

  it("a verifier failure propagates and is never treated as valid", async () => {
    const boom = new Error("boom");
    const verifier: AccessTokenVerifier = {
      verify: () => Promise.reject(boom),
    };
    const useCase = new AuthenticateAccessToken({ verifier, clock: new FixedClock(NOW) });

    const error = await rejectionOf(useCase.execute({ accessToken: "any-token" }));

    expect(error).toBe(boom);
  });
});
