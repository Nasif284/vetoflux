import { DomainError } from "@vetoflux/errors";
import { SignupRequest } from "../../domain/entities/signup-request.entity.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";

export interface StartSignUpInput {
  email: string;
  ip: string | null;
}

export interface StartSignUpSettings {
  /** For example `https://app.vetoflux.dev`, without a trailing slash. */
  dashboardOrigin: string;
  /** For example `/signup/complete`. */
  signupCompletePath: string;
  /** For example `/login`. */
  loginPath: string;
}

// The spec's limit: 3 starts per email per hour, whether or not the email has an account.
const MAX_STARTS_PER_WINDOW = 3;
const WINDOW_MILLISECONDS = 60 * 60 * 1000;

export class StartSignUp {
  readonly #transaction: IdentityTransaction;
  readonly #lookups: IdentityLookupRepository;
  readonly #tokens: OpaqueTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #settings: StartSignUpSettings;

  constructor(deps: {
    transaction: IdentityTransaction;
    lookups: IdentityLookupRepository;
    tokens: OpaqueTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    settings: StartSignUpSettings;
  }) {
    this.#transaction = deps.transaction;
    this.#lookups = deps.lookups;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: StartSignUpInput): Promise<void> {
    const email = EmailAddress.create(input.email);

    await this.#transaction.asSignup(async (repositories) => {
      const now = this.#clock.now();
      const windowStart = new Date(now.getTime() - WINDOW_MILLISECONDS);
      // Security: the count also locks the email, so concurrent starts cannot all pass the limit.
      const recent = await repositories.signupRequests.countCreatedSince(email, windowStart);
      if (recent >= MAX_STARTS_PER_WINDOW) {
        throw new DomainError("VF_RATE_LIMITED", "Too many sign-up emails. Try again later.");
      }

      const existingUserId = await this.#lookups.findUserIdByEmail(email);

      // Security: a request and a token are made in both branches, so both make the same calls
      // and take the same time, and the answer never reveals whether the email has an account.
      const token = this.#tokens.create();
      await repositories.signupRequests.add(
        SignupRequest.issue({
          id: this.#ids.newId(),
          email,
          tokenHash: token.hash,
          requestedIp: input.ip,
          now,
        }),
      );

      if (existingUserId !== null) {
        await repositories.emailOutbox.enqueueExistingAccountEmail({
          toEmail: email,
          loginUrl: this.#loginUrl(),
        });
      } else {
        await repositories.emailOutbox.enqueueSignupEmail({
          toEmail: email,
          signupUrl: this.#signupUrl(token.value),
        });
      }
    });
  }

  #loginUrl(): string {
    const { dashboardOrigin, loginPath } = this.#settings;
    return `${dashboardOrigin}${loginPath}`;
  }

  // Security: the token goes in the fragment, which browsers never send to a server, so it
  // stays out of access logs and Referer headers (spec E-Q8).
  #signupUrl(token: string): string {
    const { dashboardOrigin, signupCompletePath } = this.#settings;
    return `${dashboardOrigin}${signupCompletePath}#token=${encodeURIComponent(token)}`;
  }
}
