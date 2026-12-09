import { DomainError } from "@vetoflux/errors";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";

export interface SignOutInput {
  /** The refresh cookie's value; null when the request had no cookie. */
  refreshToken: string | null;
}

function unauthenticated(): DomainError {
  return new DomainError("VF_UNAUTHENTICATED", "Please sign in again.");
}

export class SignOut {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #tokens: OpaqueTokenFactory;
  readonly #clock: Clock;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    tokens: OpaqueTokenFactory;
    clock: Clock;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
  }

  async execute(input: SignOutInput): Promise<void> {
    if (input.refreshToken === null || input.refreshToken === "") {
      throw unauthenticated();
    }
    const hash = this.#tokens.hashOf(input.refreshToken);
    const userId = await this.#lookup.findUserIdByRefreshTokenHash(hash);
    if (userId === null) {
      throw unauthenticated();
    }

    const found = await this.#transaction.asUser(userId, async (repositories) => {
      // Locked like a refresh, so a refresh racing this sign-out finishes first and its new
      // token, being in the same family, is revoked too.
      const token = await repositories.refreshTokens.findByHashForUpdate(hash);
      if (token === null) {
        return false;
      }
      // Security: any token of the family ends it, even a rotated or expired one, so signing out
      // from a stale tab still ends the session everywhere it was refreshed.
      await repositories.refreshTokens.revokeFamily(token.familyId, this.#clock.now());
      return true;
    });
    if (!found) {
      throw unauthenticated();
    }
  }
}
