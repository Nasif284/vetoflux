import { DomainError } from "@vetoflux/errors";
import type { Clock } from "../ports/clock.ts";
import type { IdentityUnitOfWork } from "../ports/identity-unit-of-work.ts";
import type { SecureTokenFactory } from "../ports/secure-token-factory.ts";

export interface SignOutInput {
  /** The raw token from the `vf_refresh` cookie. */
  refreshToken: string;
}

/**
 * Ends the session the refresh cookie belongs to by revoking its whole token family.
 *
 * Any token of the family will do (current, rotated, expired or already revoked), and signing
 * out twice is fine. A token that matches nothing fails with VF_UNAUTHENTICATED (spec Q8).
 */
export class SignOut {
  readonly #db: IdentityUnitOfWork;
  readonly #tokens: SecureTokenFactory;
  readonly #clock: Clock;

  constructor(deps: { db: IdentityUnitOfWork; tokens: SecureTokenFactory; clock: Clock }) {
    this.#db = deps.db;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
  }

  async execute(input: SignOutInput): Promise<void> {
    const presentedHash = this.#tokens.hash(input.refreshToken);
    const now = this.#clock.now();

    const found = await this.#db.run(null, async (stores) => {
      const record = await stores.refreshTokens.findByHashForUpdate(presentedHash);
      if (record === null) {
        return false;
      }
      await stores.refreshTokens.revokeFamily(record.familyId, now);
      return true;
    });

    if (!found) {
      throw new DomainError("VF_UNAUTHENTICATED", "session is not valid");
    }
  }
}
