import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { ActionTokenRepository } from "../repositories/action-token.repository.port.ts";
import type { EmailOutboxRepository } from "../repositories/email-outbox.repository.port.ts";
import type { ExternalLoginRepository } from "../repositories/external-login.repository.port.ts";
import type { IdentityLookupRepository } from "../repositories/identity-lookup.repository.port.ts";
import type { SignupRequestRepository } from "../repositories/signup-request.repository.port.ts";
import type { RefreshTokenRepository } from "../repositories/refresh-token.repository.port.ts";
import type { UserRepository } from "../repositories/user.repository.port.ts";

export interface IdentityRepositories {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  actionTokens: ActionTokenRepository;
  emailOutbox: EmailOutboxRepository;
  externalLogins: ExternalLoginRepository;
}

export interface SignupRepositories {
  signupRequests: SignupRequestRepository;
  emailOutbox: EmailOutboxRepository;
  lookups: IdentityLookupRepository;
}

export interface SignupTokenRepositories {
  signupRequests: SignupRequestRepository;
  lookups: IdentityLookupRepository;
}

export interface NewUserRepositories extends IdentityRepositories {
  signupRequests: SignupRequestRepository;
  lookups: IdentityLookupRepository;
}

export interface InvitedUserRepositories extends IdentityRepositories {
  lookups: IdentityLookupRepository;
}

export interface IdentityTransaction {
  asUser<T>(userId: UserId, work: (repositories: IdentityRepositories) => Promise<T>): Promise<T>;

  asSignup<T>(work: (repositories: SignupRepositories) => Promise<T>): Promise<T>;

  asSignupToken<T>(
    tokenHash: TokenHash,
    work: (repositories: SignupTokenRepositories) => Promise<T>,
  ): Promise<T>;

  asNewUser<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: NewUserRepositories) => Promise<T>,
  ): Promise<T>;

  /** Opens the transaction scope that workspaces joins to redeem the invite (shared commit). */
  asNewInvitedUser<T>(
    userId: UserId,
    work: (repositories: InvitedUserRepositories) => Promise<T>,
  ): Promise<T>;
}
  