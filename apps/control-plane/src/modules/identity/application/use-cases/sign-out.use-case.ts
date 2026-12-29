import { DomainError } from "@vetoflux/errors";
import type { IIdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { IOpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { ISignOut, ISignOutInput } from "../ports/use-cases/sign-out.use-case.port.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";

function unauthenticated(): DomainError {
  return IdentityErrors.signInAgain();
}

export class SignOutUseCase implements ISignOut {
  readonly #lookup: IIdentityLookupRepository;
  readonly #transaction: IIdentityTransaction;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #clock: IClock;

  constructor(deps: {
    lookup: IIdentityLookupRepository;
    transaction: IIdentityTransaction;
    tokens: IOpaqueTokenFactory;
    clock: IClock;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
  }

  async execute(input: ISignOutInput): Promise<void> {
    if (input.refreshToken === null || input.refreshToken === "") {
      throw unauthenticated();
    }
    const hash = this.#tokens.hashOf(input.refreshToken);
    const userId = await this.#lookup.findUserIdByRefreshTokenHash(hash);
    if (userId === null) {
      throw unauthenticated();
    }

    const found = await this.#transaction.asUser(userId, async (repositories) => {
      const token = await repositories.refreshTokens.findByHashForUpdate(hash);
      if (token === null) {
        return false;
      }
      await repositories.refreshTokens.revokeFamily(token.familyId, this.#clock.now());
      return true;
    });
    if (!found) {
      throw unauthenticated();
    }
  }
}
