import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeAccessTokenVerifier } from "../../../../../test/fakes/identity/services/fake-access-token-verifier.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import { AuthenticateAccessToken } from "./authenticate-access-token.use-case.ts";

const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const SESSION_FAMILY_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const VALID_TOKEN = "header.payload.valid-signature";
const EXPIRED_TOKEN = "header.payload.expired-signature";
const UNKNOWN_TOKEN = "header.payload.forged-signature";

function setup() {
  const verifier = new FakeAccessTokenVerifier();
  const authenticate = new AuthenticateAccessToken({ verifier });

  async function failureOf(token: string): Promise<DomainError> {
    try {
      await authenticate.execute({ token });
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected AuthenticateAccessToken to fail");
  }

  return { verifier, authenticate, failureOf };
}

describe("AuthenticateAccessToken", () => {
  it("fails with VF_UNAUTHENTICATED for a malformed or wrongly signed token", async () => {
    const { authenticate, verifier } = setup();

    await expect(authenticate.execute({ token: UNKNOWN_TOKEN })).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    expect(verifier.verified).toEqual([UNKNOWN_TOKEN]);
  });

  it("fails with VF_UNAUTHENTICATED for an empty token without asking the verifier", async () => {
    const { authenticate, verifier } = setup();

    await expect(authenticate.execute({ token: "" })).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });

    expect(verifier.verified).toHaveLength(0);
  });

  it("does not echo the token in the VF_UNAUTHENTICATED message", async () => {
    const { failureOf } = setup();

    const error = await failureOf(UNKNOWN_TOKEN);

    expect(error.code).toBe("VF_UNAUTHENTICATED");
    expect(error.message).not.toContain(UNKNOWN_TOKEN);
  });

  it("fails with VF_TOKEN_EXPIRED for an expired token", async () => {
    const { authenticate, verifier } = setup();
    verifier.expire(EXPIRED_TOKEN);

    await expect(authenticate.execute({ token: EXPIRED_TOKEN })).rejects.toMatchObject({
      code: "VF_TOKEN_EXPIRED",
    });
  });

  it("does not echo the token in the VF_TOKEN_EXPIRED message", async () => {
    const { verifier, failureOf } = setup();
    verifier.expire(EXPIRED_TOKEN);

    const error = await failureOf(EXPIRED_TOKEN);

    expect(error.code).toBe("VF_TOKEN_EXPIRED");
    expect(error.message).not.toContain(EXPIRED_TOKEN);
  });

  it("lets a verifier failure propagate instead of authenticating", async () => {
    const { authenticate, verifier } = setup();
    verifier.accept(VALID_TOKEN, {
      userId: USER_ID,
      sessionFamilyId: SESSION_FAMILY_ID,
      emailVerified: true,
    });
    verifier.failWith(new Error("verifier is broken"));

    await expect(authenticate.execute({ token: VALID_TOKEN })).rejects.toThrow();
  });

  it("returns the user and session family", async () => {
    const { authenticate, verifier } = setup();
    verifier.accept(VALID_TOKEN, {
      userId: USER_ID,
      sessionFamilyId: SESSION_FAMILY_ID,
      emailVerified: true,
    });

    const principal = await authenticate.execute({ token: VALID_TOKEN });

    expect(principal.userId.value).toBe(USER_ID.value);
    expect(principal.sessionFamilyId).toBe(SESSION_FAMILY_ID);
    expect(principal.emailVerified).toBe(true);
  });

  it("returns emailVerified false exactly as claimed", async () => {
    const { authenticate, verifier } = setup();
    verifier.accept(VALID_TOKEN, {
      userId: USER_ID,
      sessionFamilyId: SESSION_FAMILY_ID,
      emailVerified: false,
    });

    const principal = await authenticate.execute({ token: VALID_TOKEN });

    expect(principal.emailVerified).toBe(false);
  });
});
