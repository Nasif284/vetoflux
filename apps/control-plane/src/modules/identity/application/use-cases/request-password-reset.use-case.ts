import { ActionToken } from "../../domain/entities/action-token.entity.ts";
import { ActionTokenPurposes } from "../../domain/enums/action-token-purpose.enum.ts";
import { RateLimitScopes, type RateLimitScope } from "../../domain/enums/rate-limit-scope.enum.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import { ClientAddress } from "../../../../shared/domain/value-objects/client-address.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { Delay } from "../ports/services/delay.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { RateLimiter, RateLimitSetting } from "../ports/services/rate-limiter.port.ts";
import type {
  RequestPasswordReset,
  RequestPasswordResetInput,
} from "../ports/use-cases/request-password-reset.use-case.port.ts";

export interface RequestPasswordResetSettings {
  dashboardOrigin: string;
  resetPasswordPath: string;
  perEmail: RateLimitSetting;
  perIp: RateLimitSetting;
  minResponseMs: number;
}

export class RequestPasswordResetUseCase implements RequestPasswordReset {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #tokens: OpaqueTokenFactory;
  readonly #rateLimiter: RateLimiter;
  readonly #delay: Delay;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #settings: RequestPasswordResetSettings;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    tokens: OpaqueTokenFactory;
    rateLimiter: RateLimiter;
    delay: Delay;
    ids: IdGenerator;
    clock: Clock;
    settings: RequestPasswordResetSettings;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#rateLimiter = deps.rateLimiter;
    this.#delay = deps.delay;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: RequestPasswordResetInput): Promise<void> {
    // Security: both branches return at the same deadline, so timing does not reveal an account.
    const deadline = new Date(this.#clock.now().getTime() + this.#settings.minResponseMs);
    const email = EmailAddress.create(input.email);

    await this.#count(
      RateLimitScopes.PASSWORD_FORGOT_BY_IP,
      ClientAddress.create(input.ip).value,
      this.#settings.perIp,
    );
    // Security: keyed on the typed email, so unknown emails are limited exactly like real ones.
    await this.#count(
      RateLimitScopes.PASSWORD_FORGOT_BY_EMAIL,
      email.value.toLowerCase(),
      this.#settings.perEmail,
    );

    const userId = await this.#lookup.findUserIdByEmail(email);
    if (userId !== null) {
      await this.#transaction.asUser(userId, (repositories) =>
        this.#issueLink(userId, input.ip, repositories),
      );
    }
    await this.#delay.until(deadline);
  }

  async #count(scope: RateLimitScope, subject: string, setting: RateLimitSetting): Promise<void> {
    const { allowed, retryAfterSeconds } = await this.#rateLimiter.hit({
      scope,
      subject,
      limit: setting.limit,
      windowSeconds: setting.windowSeconds,
    });
    if (!allowed) {
      throw IdentityErrors.passwordResetRateLimited(retryAfterSeconds);
    }
  }

  async #issueLink(
    userId: UserId,
    ip: string | null,
    repositories: IdentityRepositories,
  ): Promise<void> {
    // Security: the user row lock serialises this with other forgot and reset requests.
    const user = await repositories.users.findByIdForUpdate(userId);
    if (user === null) {
      return;
    }
    const now = this.#clock.now();
    const purpose = ActionTokenPurpose.create(ActionTokenPurposes.PASSWORD_RESET);
    await repositories.actionTokens.markOpenTokensUsed(userId, purpose, now);

    const opaque = this.#tokens.create();
    const token = ActionToken.issue({
      id: this.#ids.newId(),
      userId,
      purpose,
      tokenHash: opaque.hash,
      requestedIp: ip,
      now,
    });
    await repositories.actionTokens.add(token);
    await repositories.emailOutbox.enqueuePasswordResetEmail({
      toEmail: user.email,
      resetUrl: this.#resetUrl(opaque.value),
      linkExpiresAt: token.expiresAt,
    });
  }

  #resetUrl(token: string): string {
    const { dashboardOrigin, resetPasswordPath } = this.#settings;
    // Security: the token goes in the fragment, which browsers never send to a server.
    return `${dashboardOrigin}${resetPasswordPath}#token=${encodeURIComponent(token)}`;
  }
}
