import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { AccessTokenVerifier } from "../ports/services/access-token-verifier.port.ts";

export interface AuthenticateAccessTokenInput {
  /** The bearer token from the Authorization header. */
  token: string;
}

export interface AuthenticatedUser {
  userId: UserId;
  sessionFamilyId: string;
}

export class AuthenticateAccessToken {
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
        throw new DomainError("VF_TOKEN_EXPIRED", "Your session has expired.");
      case "invalid":
        throw unauthenticated();
    }
  }
}

function unauthenticated(): DomainError {
  return new DomainError("VF_UNAUTHENTICATED", "Please sign in again.");
}
