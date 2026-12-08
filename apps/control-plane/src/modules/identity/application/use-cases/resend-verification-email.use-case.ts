import { DomainError } from "@vetoflux/errors";
import { ActionToken } from "../../domain/entities/action-token.entity.ts";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";

export interface ResendVerificationEmailInput {
  /** The signed-in user, from the access token. */
  userId: string;
  ip: string | null;
}

export interface ResendVerificationEmailSettings {
  /** For example `https://app.vetoflux.dev`, without a trailing slash. */
  dashboardOrigin: string;
  /** For example `/verify-email`. */
  verifyEmailPath: string;
}

// The database plan's limit: "3 per hour per purpose", counting the token made at signup.
const MAX_TOKENS_PER_WINDOW = 3;
const WINDOW_MILLISECONDS = 60 * 60 * 1000;

export class ResendVerificationEmail {
  readonly #transaction: IdentityTransaction;
  readonly #tokens: OpaqueTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #settings: ResendVerificationEmailSettings;

  constructor(deps: {
    transaction: IdentityTransaction;
    tokens: OpaqueTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    settings: ResendVerificationEmailSettings;
  }) {
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: ResendVerificationEmailInput): Promise<void> {
    const userId = UserId.create(input.userId);
    const purpose = ActionTokenPurpose.create("email_verify");

    await this.#transaction.asUser(userId, async (repositories) => {
      // Security: the row lock makes concurrent resends for one user run one at a time, so two
      // of them cannot both pass the count below and get past the limit.
      const user = await repositories.users.findByIdForUpdate(userId);
      if (user === null) {
        throw new DomainError("VF_UNAUTHENTICATED", "Please sign in again.");
      }
      if (user.isEmailVerified) {
        throw new DomainError("VF_ALREADY_VERIFIED", "This email address is already verified.");
      }

      const now = this.#clock.now();
      const windowStart = new Date(now.getTime() - WINDOW_MILLISECONDS);
      const recent = await repositories.actionTokens.countCreatedSince(userId, purpose, windowStart);
      if (recent >= MAX_TOKENS_PER_WINDOW) {
        throw new DomainError("VF_RATE_LIMITED", "Too many verification emails. Try again later.");
      }

      // Security: only the newest link works, so an older email that leaked is useless.
      await repositories.actionTokens.markOpenTokensUsed(userId, purpose, now);
      const verification = this.#tokens.create();
      await repositories.actionTokens.add(
        ActionToken.issue({
          id: this.#ids.newId(),
          userId,
          purpose,
          tokenHash: verification.hash,
          requestedIp: input.ip,
          now,
        }),
      );
      await repositories.emailOutbox.enqueueVerificationEmail({
        toEmail: user.email,
        verifyUrl: this.#verifyUrl(verification.value),
      });
    });
  }

  #verifyUrl(token: string): string {
    const { dashboardOrigin, verifyEmailPath } = this.#settings;
    return `${dashboardOrigin}${verifyEmailPath}?token=${encodeURIComponent(token)}`;
  }
}
