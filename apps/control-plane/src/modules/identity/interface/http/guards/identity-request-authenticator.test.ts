import { describe, expect, it } from "vitest";
import { FakeAccessTokenVerifier } from "../../../../../../test/fakes/identity/services/fake-access-token-verifier.ts";
import { AuthenticateAccessToken } from "../../../application/use-cases/authenticate-access-token.use-case.ts";
import { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import { IdentityRequestAuthenticator } from "./identity-request-authenticator.ts";

const USER = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const SESSION_FAMILY = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";

function setup() {
  const verifier = new FakeAccessTokenVerifier();
  const authenticator = new IdentityRequestAuthenticator(new AuthenticateAccessToken({ verifier }));
  return { verifier, authenticator };
}

describe("IdentityRequestAuthenticator", () => {
  it("maps a verified token to a principal with the user ID string", async () => {
    const { verifier, authenticator } = setup();
    verifier.accept("good", {
      userId: UserId.create(USER),
      sessionFamilyId: SESSION_FAMILY,
      emailVerified: true,
    });

    await expect(authenticator.authenticate("good")).resolves.toStrictEqual({
      userId: USER,
      emailVerified: true,
    });
  });

  it("keeps emailVerified false for a restricted session", async () => {
    const { verifier, authenticator } = setup();
    verifier.accept("restricted", {
      userId: UserId.create(USER),
      sessionFamilyId: SESSION_FAMILY,
      emailVerified: false,
    });

    await expect(authenticator.authenticate("restricted")).resolves.toStrictEqual({
      userId: USER,
      emailVerified: false,
    });
  });

  it("rejects an unknown token with VF_UNAUTHENTICATED", async () => {
    const { authenticator } = setup();

    await expect(authenticator.authenticate("forged")).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });
  });

  it("rejects an expired token with VF_TOKEN_EXPIRED", async () => {
    const { verifier, authenticator } = setup();
    verifier.expire("old");

    await expect(authenticator.authenticate("old")).rejects.toMatchObject({
      code: "VF_TOKEN_EXPIRED",
    });
  });

  it("lets a verifier failure propagate unchanged", async () => {
    const { verifier, authenticator } = setup();
    const failure = new Error("key store down");
    verifier.failWith(failure);

    await expect(authenticator.authenticate("anything")).rejects.toBe(failure);
  });
});
