import { DomainError } from "@vetoflux/errors";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { SignOut, SignOutInput } from "../ports/use-cases/sign-out.use-case.port.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";

function unauthenticated(): DomainError {
  return IdentityErrors.signInAgain();
}

export class SignOutUseCase implements SignOut {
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
      // Locked like a refresh, so a racing refresh finishes first and its new token is revoked too.
      const token = await repositories.refreshTokens.findByHashForUpdate(hash);
      if (token === null) {
        return false;
      }
      // Security: any token of the family, even rotated or expired, ends the whole session.
      await repositories.refreshTokens.revokeFamily(token.familyId, this.#clock.now());
      return true;
    });
    if (!found) {
      throw unauthenticated();
    }
  }
}
