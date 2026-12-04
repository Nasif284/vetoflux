import { DomainError } from "@vetoflux/errors";
import { ActionToken } from "../../domain/action-token.ts";
import type { Clock } from "../ports/clock.ts";
import type { IdGenerator } from "../ports/id-generator.ts";
import type { IdentityUnitOfWork } from "../ports/identity-unit-of-work.ts";
import type { SecureTokenFactory } from "../ports/secure-token-factory.ts";
import { verificationUrl } from "../verification-link.ts";

export interface ResendVerificationEmailInput {
  /** The signed-in user, from the access token (spec Q12: resending needs a sign-in). */
  userId: string;
}

/** At most this many verification emails per user per window (db doc index on action tokens). */
export const VERIFY_EMAILS_PER_WINDOW = 3;
export const VERIFY_EMAIL_WINDOW_MS = 60 * 60 * 1000;

/**
 * Sends a new verification link and voids the older ones, so only the newest link works.
 *
 * The sign-up email counts toward the limit (spec Q12, confirmed 4 Dec 2026), so a mailbox
 * gets at most 3 verification emails an hour, whoever asks.
 */
export class ResendVerificationEmail {
  readonly #db: IdentityUnitOfWork;
  readonly #tokens: SecureTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #dashboardOrigin: string;

  constructor(deps: {
    db: IdentityUnitOfWork;
    tokens: SecureTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    /** Where the verification link points, e.g. https://app.vetoflux.com. */
    dashboardOrigin: string;
  }) {
    this.#db = deps.db;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#dashboardOrigin = deps.dashboardOrigin;
  }

  async execute(input: ResendVerificationEmailInput): Promise<void> {
    const now = this.#clock.now();

    await this.#db.run(input.userId, async (stores) => {
      // Loaded first: the store locks the user's row, so two resends at once run one after
      // the other and cannot both pass the count below.
      const user = await stores.users.findById(input.userId);
      if (user === null) {
        // A valid access token for a user who no longer exists: treat as signed out.
        throw new DomainError("VF_UNAUTHENTICATED", "session is not valid");
      }
      if (user.emailVerifiedAt !== null) {
        throw new DomainError("VF_ALREADY_VERIFIED", "email is already verified");
      }

      const since = new Date(now.getTime() - VERIFY_EMAIL_WINDOW_MS);
      const sent = await stores.actionTokens.countSince(user.id, "email_verify", since);
      if (sent >= VERIFY_EMAILS_PER_WINDOW) {
        throw new DomainError("VF_RATE_LIMITED", "too many verification emails, try later");
      }

      await stores.actionTokens.invalidateOpen(user.id, "email_verify", now);

      const verify = this.#tokens.create();
      await stores.actionTokens.insert(
        ActionToken.issue({
          id: this.#ids.next(),
          userId: user.id,
          purpose: "email_verify",
          // Only the hash is stored; the token itself exists only in the emailed link.
          tokenHash: verify.hash,
          now,
        }),
      );
      await stores.outbox.enqueue({
        template: "email_verify",
        toEmail: user.email,
        payload: { verificationUrl: verificationUrl(this.#dashboardOrigin, verify.token) },
      });
    });
  }
}
