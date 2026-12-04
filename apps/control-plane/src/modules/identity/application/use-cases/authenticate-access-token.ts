import { DomainError } from "@vetoflux/errors";
import type { AccessTokenVerifier } from "../ports/access-tokens.ts";
import type { Clock } from "../ports/clock.ts";

export interface AuthenticateAccessTokenInput {
  /** The token from `Authorization: Bearer …`. Never the refresh cookie. */
  accessToken: string;
}

/**
 * Finds the signed-in user behind an access token, or refuses the request.
 *
 * The verifier checks the signature, algorithm, issuer, audience, type and expiry (spec Q6).
 * This use case only turns its answer into a result or an error. Every failure except expiry
 * gives one VF_UNAUTHENTICATED, so a caller cannot tell a forged token from a malformed one.
 * Expiry is told apart because the dashboard then refreshes silently (uiux.md).
 */
export class AuthenticateAccessToken {
  readonly #verifier: AccessTokenVerifier;
  readonly #clock: Clock;

  constructor(deps: { verifier: AccessTokenVerifier; clock: Clock }) {
    this.#verifier = deps.verifier;
    this.#clock = deps.clock;
  }

  async execute(input: AuthenticateAccessTokenInput): Promise<{ userId: string }> {
    // If the verifier itself throws, the error goes up unchanged: the request fails, it is
    // never let through (fail closed).
    const check = await this.#verifier.verify(input.accessToken, this.#clock.now());

    switch (check.status) {
      case "valid":
        return { userId: check.userId };
      case "expired":
        throw new DomainError("VF_TOKEN_EXPIRED", "access token has expired");
      case "invalid":
        throw new DomainError("VF_UNAUTHENTICATED", "access token is not valid");
    }
  }
}
