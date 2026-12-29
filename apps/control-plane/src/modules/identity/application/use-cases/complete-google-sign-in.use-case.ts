import { DomainError } from "@vetoflux/errors";
import { ExternalLogin } from "../../domain/entities/external-login.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import {
  DISPLAY_NAME_MAX_LENGTH,
  DisplayName,
} from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IIdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IGoogleIdentity, IGoogleProfile } from "../ports/services/google-identity.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IIdentityRepositories,
  IIdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { IOAuthState, IOAuthStateSealer } from "../ports/services/oauth-state-sealer.port.ts";
import type { ISecretComparer } from "../ports/services/secret-comparer.port.ts";
import type {
  IIssuedSession,
  IIssueSession,
} from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  ICompleteGoogleSignIn,
  ICompleteGoogleSignInInput,
  ICompleteGoogleSignInResult,
} from "../ports/use-cases/complete-google-sign-in.use-case.port.ts";
import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { ExternalLoginProviders } from "../../domain/enums/external-login-provider.enum.ts";

interface IRequestContext {
  ip: string | null;
  userAgent: string | null;
  now: Date;
}

function stateInvalid(): DomainError {
  return IdentityErrors.googleStateInvalid();
}

export class CompleteGoogleSignInUseCase implements ICompleteGoogleSignIn {
  readonly #sealer: IOAuthStateSealer;
  readonly #comparer: ISecretComparer;
  readonly #google: IGoogleIdentity;
  readonly #lookup: IIdentityLookupRepository;
  readonly #transaction: IIdentityTransaction;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;
  readonly #issueSession: IIssueSession;

  constructor(deps: {
    sealer: IOAuthStateSealer;
    comparer: ISecretComparer;
    google: IGoogleIdentity;
    lookup: IIdentityLookupRepository;
    transaction: IIdentityTransaction;
    ids: IIdGenerator;
    clock: IClock;
    issueSession: IIssueSession;
  }) {
    this.#sealer = deps.sealer;
    this.#comparer = deps.comparer;
    this.#google = deps.google;
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#issueSession = deps.issueSession;
  }

  async execute(input: ICompleteGoogleSignInInput): Promise<ICompleteGoogleSignInResult> {
    const opened = this.#openState(input);

    const exchange = await this.#google.exchangeCode({
      code: input.code,
      codeVerifier: opened.codeVerifier,
      nonce: opened.nonce,
      ...(input.iss !== undefined && input.iss !== null ? { iss: input.iss } : {}),
    });
    if (exchange.outcome === "rejected") {
      throw stateInvalid();
    }
    const { profile } = exchange;
    const context: IRequestContext = {
      ip: input.ip,
      userAgent: input.userAgent,
      now: this.#clock.now(),
    };

    const linkedUserId = await this.#lookup.findUserIdByExternalLogin(
      ExternalLoginProviders.GOOGLE,
      profile.subject,
    );
    if (linkedUserId !== null) {
      const session = await this.#signInLinkedUser(linkedUserId, context);
      return { userId: linkedUserId, session, returnTo: opened.returnTo };
    }

    if (!profile.emailVerified) {
      throw IdentityErrors.googleEmailUnverified();
    }
    const email = EmailAddress.create(profile.email);
    const existingUserId = await this.#lookup.findUserIdByEmail(email);
    if (existingUserId !== null) {
      const session = await this.#linkExistingUser(existingUserId, profile, context);
      return { userId: existingUserId, session, returnTo: opened.returnTo };
    }
    const created = await this.#createUser(email, profile, context);
    return { ...created, returnTo: opened.returnTo };
  }

  #openState(input: ICompleteGoogleSignInInput): IOAuthState {
    if (input.sealedState === null || input.sealedState === "") {
      throw stateInvalid();
    }
    const opened = this.#sealer.open(input.sealedState);
    if (opened === null) {
      throw stateInvalid();
    }
    if (this.#clock.now().getTime() >= opened.expiresAt.getTime()) {
      throw stateInvalid();
    }
    if (!this.#comparer.equal(input.state, opened.state)) {
      throw stateInvalid();
    }
    return opened;
  }

  async #signInLinkedUser(userId: UserId, context: IRequestContext): Promise<IIssuedSession> {
    return this.#transaction.asUser(userId, async (repositories) => {
      const user = await repositories.users.findById(userId);
      if (user === null) {
        throw IdentityErrors.googleSignInFailed();
      }
      user.recordSuccessfulLogin(context.now);
      await repositories.users.save(user);
      return this.#startSession(user, context, repositories);
    });
  }

  async #linkExistingUser(
    userId: UserId,
    profile: IGoogleProfile,
    context: IRequestContext,
  ): Promise<IIssuedSession> {
    return this.#transaction.asUser(userId, async (repositories) => {
      const user = await repositories.users.findByIdForUpdate(userId);
      if (user === null) {
        throw IdentityErrors.googleSignInFailed();
      }
      user.recordSuccessfulLogin(context.now);
      await repositories.users.save(user);
      await repositories.externalLogins.add(this.#googleLogin(userId, profile, context.now));
      return this.#startSession(user, context, repositories);
    });
  }

  async #createUser(
    email: EmailAddress,
    profile: IGoogleProfile,
    context: IRequestContext,
  ): Promise<{ userId: UserId; session: IIssuedSession }> {
    const user = User.registerFromGoogle({
      id: UserId.create(this.#ids.newId()),
      email,
      displayName: displayNameFor(profile.name, email),
      securityStamp: this.#ids.newId(),
      now: context.now,
    });
    user.recordSuccessfulLogin(context.now);
    const session = await this.#transaction.asUser(user.id, async (repositories) => {
      await repositories.users.add(user);
      await repositories.externalLogins.add(this.#googleLogin(user.id, profile, context.now));
      return this.#startSession(user, context, repositories);
    });
    return { userId: user.id, session };
  }

  #googleLogin(userId: UserId, profile: IGoogleProfile, now: Date): ExternalLogin {
    return ExternalLogin.create({
      id: this.#ids.newId(),
      userId,
      provider: ExternalLoginProviders.GOOGLE,
      providerUserId: profile.subject,
      now,
    });
  }

  #startSession(
    user: User,
    context: IRequestContext,
    repositories: IIdentityRepositories,
  ): Promise<IIssuedSession> {
    return this.#issueSession.execute({
      userId: user.id,
      ip: context.ip,
      userAgent: context.userAgent,
      repositories,
    });
  }
}

function displayNameFor(name: string | null, email: EmailAddress): DisplayName {
  if (name !== null) {
    try {
      return DisplayName.create(name);
    } catch (error) {
      if (!(error instanceof DomainError)) {
        throw error;
      }
    }
  }
  const localPart = email.value.slice(0, email.value.lastIndexOf("@"));
  return DisplayName.create(Array.from(localPart).slice(0, DISPLAY_NAME_MAX_LENGTH).join(""));
}
