import { DomainError } from "@vetoflux/errors";
import type { AccessTokenVerifier } from "../ports/services/access-token-verifier.port.ts";
import type {
  AuthenticateAccessToken,
  AuthenticateAccessTokenInput,
  AuthenticatedUser,
} from "../ports/use-cases/authenticate-access-token.use-case.port.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";

export class AuthenticateAccessTokenUseCase implements AuthenticateAccessToken {
  readonly #verifier: AccessTokenVerifier;

  constructor(deps: { verifier: AccessTokenVerifier }) {
    this.#verifier = deps.verifier;
  }

  async execute(input: AuthenticateAccessTokenInput): Promise<AuthenticatedUser> {
    if (input.token === "") {
      throw unauthenticated();
    }

    const verification = await this.#verifier.verify(input.token);
    // Security: the messages never include the token, and "invalid" does not say which check failed.
    switch (verification.outcome) {
      case "valid":
        return {
          userId: verification.claims.userId,
          sessionFamilyId: verification.claims.sessionFamilyId,
        };
      case "expired":
        throw IdentityErrors.sessionExpired();
      case "invalid":
        throw unauthenticated();
    }
  }
}

function unauthenticated(): DomainError {
  return IdentityErrors.signInAgain();
}
