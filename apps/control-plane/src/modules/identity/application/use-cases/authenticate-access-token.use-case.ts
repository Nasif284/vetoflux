import { DomainError } from "@vetoflux/errors";
import type { IAccessTokenVerifier } from "../ports/services/access-token-verifier.port.ts";
import type {
  IAuthenticateAccessToken,
  IAuthenticateAccessTokenInput,
  IAuthenticatedUser,
} from "../ports/use-cases/authenticate-access-token.use-case.port.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";

export class AuthenticateAccessTokenUseCase implements IAuthenticateAccessToken {
  readonly #verifier: IAccessTokenVerifier;

  constructor(deps: { verifier: IAccessTokenVerifier }) {
    this.#verifier = deps.verifier;
  }

  async execute(input: IAuthenticateAccessTokenInput): Promise<IAuthenticatedUser> {
    if (input.token === "") {
      throw unauthenticated();
    }

    const verification = await this.#verifier.verify(input.token);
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
