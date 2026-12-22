import type { ActionToken } from "../../../../src/modules/identity/domain/entities/action-token.entity.ts";
import type { ExternalLogin } from "../../../../src/modules/identity/domain/entities/external-login.entity.ts";
import type { RefreshToken } from "../../../../src/modules/identity/domain/entities/refresh-token.entity.ts";
import type { User } from "../../../../src/modules/identity/domain/entities/user.entity.ts";
import type { SignupRequest } from "../../../../src/modules/identity/domain/entities/signup-request.entity.ts";
import type {
  ExistingAccountEmail,
  PasswordResetEmail,
  SignupEmail,
} from "../../../../src/modules/identity/application/ports/repositories/email-outbox.repository.port.ts";

export interface IdentityStoreSnapshot {
  users: Map<string, User>;
  refreshTokens: Map<string, RefreshToken>;
  actionTokens: Map<string, ActionToken>;
  externalLogins: Map<string, ExternalLogin>;
  signupRequests: Map<string, SignupRequest>;
  signupEmails: SignupEmail[];
  existingAccountEmails: ExistingAccountEmail[];
  passwordResetEmails: PasswordResetEmail[];
}

export class InMemoryIdentityStore {
  users = new Map<string, User>();
  refreshTokens = new Map<string, RefreshToken>();
  actionTokens = new Map<string, ActionToken>();
  externalLogins = new Map<string, ExternalLogin>();
  signupRequests = new Map<string, SignupRequest>();
  signupEmails: SignupEmail[] = [];
  existingAccountEmails: ExistingAccountEmail[] = [];
  passwordResetEmails: PasswordResetEmail[] = [];

  snapshot(): IdentityStoreSnapshot {
    return {
      users: new Map(this.users),
      refreshTokens: new Map(this.refreshTokens),
      actionTokens: new Map(this.actionTokens),
      externalLogins: new Map(this.externalLogins),
      signupRequests: new Map(this.signupRequests),
      signupEmails: [...this.signupEmails],
      existingAccountEmails: [...this.existingAccountEmails],
      passwordResetEmails: [...this.passwordResetEmails],
    };
  }

  restore(snapshot: IdentityStoreSnapshot): void {
    this.users = new Map(snapshot.users);
    this.refreshTokens = new Map(snapshot.refreshTokens);
    this.actionTokens = new Map(snapshot.actionTokens);
    this.externalLogins = new Map(snapshot.externalLogins);
    this.signupRequests = new Map(snapshot.signupRequests);
    this.signupEmails = [...snapshot.signupEmails];
    this.existingAccountEmails = [...snapshot.existingAccountEmails];
    this.passwordResetEmails = [...snapshot.passwordResetEmails];
  }
}
