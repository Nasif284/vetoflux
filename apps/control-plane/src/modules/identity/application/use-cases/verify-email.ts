import { DomainError } from "@vetoflux/errors";
import type { Clock } from "../ports/clock.ts";
import type { IdentityUnitOfWork } from "../ports/identity-unit-of-work.ts";
import type { SecureTokenFactory } from "../ports/secure-token-factory.ts";

export interface VerifyEmailInput {
  /** The raw token from the emailed link. */
  token: string;
}

/**
 * Confirms a user's email with the one-time token from the verification link. No sign-in is
 * needed (spec Q12): holding the token is the proof.
 *
 * An unknown, used or expired token fails with the same VF_TOKEN_INVALID and message, so the
 * API never tells an attacker which case they hit.
 */
export class VerifyEmail {
  readonly #db: IdentityUnitOfWork;
  readonly #tokens: SecureTokenFactory;
  readonly #clock: Clock;

  constructor(deps: { db: IdentityUnitOfWork; tokens: SecureTokenFactory; clock: Clock }) {
    this.#db = deps.db;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
  }

  async execute(input: VerifyEmailInput): Promise<{ emailVerifiedAt: Date }> {
    // Only the hash is stored, so the lookup is by hash.
    const tokenHash = this.#tokens.hash(input.token);
    const now = this.#clock.now();

    // One unit of work: the token is spent and the user verified together, or neither is.
    return this.#db.run(null, async (stores) => {
      const token = await stores.actionTokens.findByHash(tokenHash, "email_verify");
      if (token === null) {
        throw invalidToken();
      }
      // Throws VF_TOKEN_INVALID (same message) if the token is used or expired.
      token.markUsed(now);

      const user = await stores.users.findById(token.userId);
      if (user === null) {
        // Cannot happen while the foreign key holds; refuse rather than guess (fail closed).
        throw invalidToken();
      }
      user.markEmailVerified(now);
      await stores.users.update(user);

      // Stored only if still unused, so two requests racing with one token cannot both win.
      await stores.actionTokens.markUsed(token);

      return { emailVerifiedAt: now };
    });
  }
}

/** The same error as `ActionToken.markUsed` gives, so every refusal looks alike. */
function invalidToken(): DomainError {
  return new DomainError("VF_TOKEN_INVALID", "token is invalid");
}
