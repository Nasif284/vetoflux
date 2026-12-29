import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IActionTokenRepository } from "../repositories/action-token.repository.port.ts";
import type { IEmailOutboxRepository } from "../repositories/email-outbox.repository.port.ts";
import type { IExternalLoginRepository } from "../repositories/external-login.repository.port.ts";
import type { IIdentityLookupRepository } from "../repositories/identity-lookup.repository.port.ts";
import type { ISignupRequestRepository } from "../repositories/signup-request.repository.port.ts";
import type { IRefreshTokenRepository } from "../repositories/refresh-token.repository.port.ts";
import type { IUserRepository } from "../repositories/user.repository.port.ts";

export interface IIdentityRepositories {
  users: IUserRepository;
  refreshTokens: IRefreshTokenRepository;
  actionTokens: IActionTokenRepository;
  emailOutbox: IEmailOutboxRepository;
  externalLogins: IExternalLoginRepository;
}

export interface ISignupRepositories {
  signupRequests: ISignupRequestRepository;
  emailOutbox: IEmailOutboxRepository;
  lookups: IIdentityLookupRepository;
}

export interface ISignupTokenRepositories {
  signupRequests: ISignupRequestRepository;
  lookups: IIdentityLookupRepository;
}

export interface INewUserRepositories extends IIdentityRepositories {
  signupRequests: ISignupRequestRepository;
  lookups: IIdentityLookupRepository;
}

export interface IInvitedUserRepositories extends IIdentityRepositories {
  lookups: IIdentityLookupRepository;
}

export interface IIdentityTransaction {
  asUser<T>(userId: UserId, work: (repositories: IIdentityRepositories) => Promise<T>): Promise<T>;

  asSignup<T>(work: (repositories: ISignupRepositories) => Promise<T>): Promise<T>;

  asSignupToken<T>(
    tokenHash: TokenHash,
    work: (repositories: ISignupTokenRepositories) => Promise<T>,
  ): Promise<T>;

  asNewUser<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: INewUserRepositories) => Promise<T>,
  ): Promise<T>;

  asNewInvitedUser<T>(
    userId: UserId,
    work: (repositories: IInvitedUserRepositories) => Promise<T>,
  ): Promise<T>;
}
  