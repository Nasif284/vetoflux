import { DomainError } from "@vetoflux/errors";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";

export interface VerifyEmailInput {
  /** The token from the emailed link. */
  token: string;
}

export interface VerifyEmailResult {
  emailVerifiedAt: Date;
}

// Security: one message for every failure, the same as ActionToken.consume gives, so a caller
// cannot tell an unknown link from a used, expired or wrong-purpose one.
function tokenInvalid(): DomainError {
  return new DomainError("VF_TOKEN_INVALID", "The link is invalid or has expired.");
}

export class VerifyEmail {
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

  async execute(input: VerifyEmailInput): Promise<VerifyEmailResult> {
    if (input.token === "") {
      throw tokenInvalid();
    }
    const hash = this.#tokens.hashOf(input.token);
    const userId = await this.#lookup.findUserIdByActionTokenHash(hash);
    if (userId === null) {
      throw tokenInvalid();
    }

    return this.#transaction.asUser(userId, async (repositories) => {
      // Locked, so two clicks on one link cannot both pass the "unused" check.
      const token = await repositories.actionTokens.findByHashForUpdate(hash);
      if (token === null || !token.userId.equals(userId)) {
        throw tokenInvalid();
      }
      const user = await repositories.users.findById(userId);
      if (user === null) {
        throw tokenInvalid();
      }

      const now = this.#clock.now();
      token.consume(ActionTokenPurpose.create("email_verify"), now);
      // An already verified user still uses up the token and keeps the first time (spec Q13).
      user.markEmailVerified(now);
      await repositories.actionTokens.save(token);
      await repositories.users.save(user);

      const emailVerifiedAt = user.emailVerifiedAt;
      if (emailVerifiedAt === null) {
        throw new DomainError("VF_INTERNAL", "The user is not verified after verifying.");
      }
      // Security: no session is issued here; the link proves the mailbox, not the account owner.
      return { emailVerifiedAt };
    });
  }
}
