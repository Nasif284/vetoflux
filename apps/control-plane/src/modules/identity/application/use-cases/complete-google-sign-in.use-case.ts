import { DomainError } from "@vetoflux/errors";
import { ExternalLogin } from "../../domain/entities/external-login.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import {
  DISPLAY_NAME_MAX_LENGTH,
  DisplayName,
} from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { GoogleIdentity, GoogleProfile } from "../ports/services/google-identity.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IdentityRepositories,
  IdentityTransaction,
} from "../ports/services/identity-transaction.port.ts";
import type { OAuthState, OAuthStateSealer } from "../ports/services/oauth-state-sealer.port.ts";
import type { SecretComparer } from "../ports/services/secret-comparer.port.ts";
import type { IssueSession, IssuedSession } from "./issue-session.use-case.ts";

export interface CompleteGoogleSignInInput {
  /** The `code` query parameter of Google's redirect. */
  code: string;
  /** The `state` query parameter of Google's redirect. */
  state: string;
  /** The state cookie, or null when the browser sent none. */
  sealedState: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface CompleteGoogleSignInResult {
  userId: UserId;
  session: IssuedSession;
  /** The dashboard path sealed at the start, already checked by `ReturnPath`. */
  returnTo: string;
}

interface RequestContext {
  ip: string | null;
  userAgent: string | null;
  now: Date;
}

// Security: one answer for a missing, forged, expired or mismatched state and for a code or ID
// token Google rejects, so a failed callback does not reveal which check failed (spec §12 Q8).
function stateInvalid(): DomainError {
  return new DomainError("VF_OAUTH_STATE_INVALID", "Google sign-in failed. Please try again.");
}

export class CompleteGoogleSignIn {
  readonly #sealer: OAuthStateSealer;
  readonly #comparer: SecretComparer;
  readonly #google: GoogleIdentity;
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #issueSession: IssueSession;

  constructor(deps: {
    sealer: OAuthStateSealer;
    comparer: SecretComparer;
    google: GoogleIdentity;
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    ids: IdGenerator;
    clock: Clock;
    issueSession: IssueSession;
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

  async execute(input: CompleteGoogleSignInInput): Promise<CompleteGoogleSignInResult> {
    const opened = this.#openState(input);

    const exchange = await this.#google.exchangeCode({
      code: input.code,
      codeVerifier: opened.codeVerifier,
      nonce: opened.nonce,
    });
    if (exchange.outcome === "rejected") {
      throw stateInvalid();
    }
    const { profile } = exchange;
    const context: RequestContext = {
      ip: input.ip,
      userAgent: input.userAgent,
      now: this.#clock.now(),
    };

    // The Google subject is matched first: it never changes, while the email can.
    const linkedUserId = await this.#lookup.findUserIdByExternalLogin("google", profile.subject);
    if (linkedUserId !== null) {
      const session = await this.#signInLinkedUser(linkedUserId, context);
      return { userId: linkedUserId, session, returnTo: opened.returnTo };
    }

    // Security: an unverified Google email proves nothing about who owns the address, so it may
    // neither create an account nor claim an existing one.
    if (!profile.emailVerified) {
      throw new DomainError(
        "VF_OAUTH_EMAIL_UNVERIFIED",
        "Google has not verified this email address.",
      );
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

  #openState(input: CompleteGoogleSignInInput): OAuthState {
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
    // Security: constant-time compare, so response timing does not leak the expected state.
    if (!this.#comparer.equal(input.state, opened.state)) {
      throw stateInvalid();
    }
    return opened;
  }

  // Security: a Google sign-in proves the owner, so it also clears a password lockout; the lock
  // only defends against password guessing (spec §12 Q8).
  async #signInLinkedUser(userId: UserId, context: RequestContext): Promise<IssuedSession> {
    return this.#transaction.asUser(userId, async (repositories) => {
      const user = await repositories.users.findById(userId);
      if (user === null) {
        throw new DomainError("VF_UNAUTHENTICATED", "Google sign-in failed.");
      }
      user.recordSuccessfulLogin(context.now);
      await repositories.users.save(user);
      return this.#startSession(user, context, repositories);
    });
  }

  async #linkExistingUser(
    userId: UserId,
    profile: GoogleProfile,
    context: RequestContext,
  ): Promise<IssuedSession> {
    return this.#transaction.asUser(userId, async (repositories) => {
      const user = await repositories.users.findByIdForUpdate(userId);
      if (user === null) {
        throw new DomainError("VF_UNAUTHENTICATED", "Google sign-in failed.");
      }
      if (!user.isEmailVerified) {
        // Security: the password may belong to someone who registered this email before its
        // owner, so it is removed and every session made with it is revoked (spec §12 Q8).
        user.takeOverByVerifiedGoogle({ newSecurityStamp: this.#ids.newId(), now: context.now });
        await repositories.refreshTokens.revokeAllForUser(userId, context.now);
      }
      user.recordSuccessfulLogin(context.now);
      await repositories.users.save(user);
      await repositories.externalLogins.add(this.#googleLogin(userId, profile, context.now));
      return this.#startSession(user, context, repositories);
    });
  }

  async #createUser(
    email: EmailAddress,
    profile: GoogleProfile,
    context: RequestContext,
  ): Promise<{ userId: UserId; session: IssuedSession }> {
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

  #googleLogin(userId: UserId, profile: GoogleProfile, now: Date): ExternalLogin {
    return ExternalLogin.create({
      id: this.#ids.newId(),
      userId,
      provider: "google",
      providerUserId: profile.subject,
      now,
    });
  }

  #startSession(
    user: User,
    context: RequestContext,
    repositories: IdentityRepositories,
  ): Promise<IssuedSession> {
    return this.#issueSession.execute({
      userId: user.id,
      emailVerified: user.isEmailVerified,
      ip: context.ip,
      userAgent: context.userAgent,
      repositories,
    });
  }
}

// Google's `name` is optional and unchecked, so a missing or invalid one falls back to the
// email's local part rather than refusing the sign-up (spec §12 Q8).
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
