import { ActionTokenPurposes } from "../../domain/enums/action-token-purpose.enum.ts";
import { RateLimitScopes } from "../../domain/enums/rate-limit-scope.enum.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import type { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import { ClientAddress } from "../../../../shared/domain/value-objects/client-address.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { PasswordHasher } from "../ports/services/password-hasher.port.ts";
import type { RateLimiter, RateLimitSetting } from "../ports/services/rate-limiter.port.ts";
import type {
  ResetPassword,
  ResetPasswordInput,
} from "../ports/use-cases/reset-password.use-case.port.ts";

export interface ResetPasswordSettings {
  perIp: RateLimitSetting;
}

// 32 random bytes in base64url.
const OPAQUE_TOKEN_MAX_LENGTH = 43;

export class ResetPasswordUseCase implements ResetPassword {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #tokens: OpaqueTokenFactory;
  readonly #passwords: PasswordHasher;
  readonly #rateLimiter: RateLimiter;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #settings: ResetPasswordSettings;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    tokens: OpaqueTokenFactory;
    passwords: PasswordHasher;
    rateLimiter: RateLimiter;
    ids: IdGenerator;
    clock: Clock;
    settings: ResetPasswordSettings;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#tokens = deps.tokens;
    this.#passwords = deps.passwords;
    this.#rateLimiter = deps.rateLimiter;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#settings = deps.settings;
  }

  async execute(input: ResetPasswordInput): Promise<void> {
    const password = PlainPassword.create(input.password);
    const { perIp } = this.#settings;
    const { allowed, retryAfterSeconds } = await this.#rateLimiter.hit({
      scope: RateLimitScopes.PASSWORD_RESET_BY_IP,
      subject: ClientAddress.create(input.ip).value,
      limit: perIp.limit,
      windowSeconds: perIp.windowSeconds,
    });
    if (!allowed) {
      throw IdentityErrors.passwordResetRateLimited(retryAfterSeconds);
    }

    if (input.token === "" || input.token.length > OPAQUE_TOKEN_MAX_LENGTH) {
      throw IdentityErrors.linkInvalid();
    }
    const hash = this.#tokens.hashOf(input.token);
    const userId = await this.#lookup.findUserIdByActionTokenHash(hash);
    if (userId === null) {
      throw IdentityErrors.linkInvalid();
    }
    const purpose = ActionTokenPurpose.create(ActionTokenPurposes.PASSWORD_RESET);

    // Security: a dead link is refused before Argon2, so junk tokens cost no hashing.
    await this.#transaction.asUser(userId, async (repositories) => {
      const token = await repositories.actionTokens.findByHash(hash);
      if (token === null || !token.isUsableAt(purpose, this.#clock.now())) {
        throw IdentityErrors.linkInvalid();
      }
    });

    // Security: hashed outside any transaction, so a slow Argon2 run holds no row lock.
    const passwordHash = await this.#passwords.hash(password);

    await this.#transaction.asUser(userId, (repositories) =>
      this.#apply(userId, hash, purpose, passwordHash, repositories),
    );
  }

  async #apply(
    userId: UserId,
    hash: TokenHash,
    purpose: ActionTokenPurpose,
    passwordHash: PasswordHash,
    repositories: IdentityRepositories,
  ): Promise<void> {
    // Security: the user row is locked first, like forgot and refresh, so no refresh survives.
    const user = await repositories.users.findByIdForUpdate(userId);
    if (user === null) {
      throw IdentityErrors.linkInvalid();
    }
    const token = await repositories.actionTokens.findByHashForUpdate(hash);
    if (token === null) {
      throw IdentityErrors.linkInvalid();
    }
    const now = this.#clock.now();
    token.consume(purpose, now);
    user.resetPassword({ passwordHash, securityStamp: this.#ids.newId() });

    await repositories.users.save(user);
    await repositories.actionTokens.save(token);
    await repositories.actionTokens.markOpenTokensUsed(userId, purpose, now);
    // Security: every session ends with the old password, in the same transaction.
    await repositories.refreshTokens.revokeAllForUser(userId, now);
  }
}
