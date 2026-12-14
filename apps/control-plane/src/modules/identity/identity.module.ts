import { Module, type DynamicModule, type Provider } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import type { IdentityLookupRepository } from "./application/ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "./application/ports/services/clock.port.ts";
import type { GoogleIdentity } from "./application/ports/services/google-identity.port.ts";
import type { IdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { IdentityTransaction } from "./application/ports/services/identity-transaction.port.ts";
import type { OAuthStateSealer } from "./application/ports/services/oauth-state-sealer.port.ts";
import type { OpaqueTokenFactory } from "./application/ports/services/opaque-token-factory.port.ts";
import type { PasswordHasher } from "./application/ports/services/password-hasher.port.ts";
import type { PkceGenerator } from "./application/ports/services/pkce-generator.port.ts";
import type { SecretComparer } from "./application/ports/services/secret-comparer.port.ts";
import { AuthenticateAccessTokenUseCase } from "./application/use-cases/authenticate-access-token.use-case.ts";
import {
  AUTHENTICATE_ACCESS_TOKEN,
  type AuthenticateAccessToken,
} from "./application/ports/use-cases/authenticate-access-token.use-case.port.ts";
import { CompleteGoogleSignInUseCase } from "./application/use-cases/complete-google-sign-in.use-case.ts";
import {
  COMPLETE_GOOGLE_SIGN_IN,
  type CompleteGoogleSignIn,
} from "./application/ports/use-cases/complete-google-sign-in.use-case.port.ts";
import { CompleteSignUpUseCase } from "./application/use-cases/complete-sign-up.use-case.ts";
import {
  COMPLETE_SIGN_UP,
  type CompleteSignUp,
} from "./application/ports/use-cases/complete-sign-up.use-case.port.ts";
import { GetUserProfileUseCase } from "./application/use-cases/get-user-profile.use-case.ts";
import {
  GET_USER_PROFILE,
  type GetUserProfile,
} from "./application/ports/use-cases/get-user-profile.use-case.port.ts";
import { IssueSessionUseCase } from "./application/use-cases/issue-session.use-case.ts";
import {
  ISSUE_SESSION,
  type IssueSession,
} from "./application/ports/use-cases/issue-session.use-case.port.ts";
import { RefreshSessionUseCase } from "./application/use-cases/refresh-session.use-case.ts";
import {
  REFRESH_SESSION,
  type RefreshSession,
} from "./application/ports/use-cases/refresh-session.use-case.port.ts";
import { SignInWithPasswordUseCase } from "./application/use-cases/sign-in-with-password.use-case.ts";
import {
  SIGN_IN_WITH_PASSWORD,
  type SignInWithPassword,
} from "./application/ports/use-cases/sign-in-with-password.use-case.port.ts";
import { SignOutUseCase } from "./application/use-cases/sign-out.use-case.ts";
import { SIGN_OUT, type SignOut } from "./application/ports/use-cases/sign-out.use-case.port.ts";
import { StartGoogleSignInUseCase } from "./application/use-cases/start-google-sign-in.use-case.ts";
import {
  START_GOOGLE_SIGN_IN,
  type StartGoogleSignIn,
} from "./application/ports/use-cases/start-google-sign-in.use-case.port.ts";
import { StartSignUpUseCase } from "./application/use-cases/start-sign-up.use-case.ts";
import {
  START_SIGN_UP,
  type StartSignUp,
} from "./application/ports/use-cases/start-sign-up.use-case.port.ts";
import { LockoutPolicy } from "./domain/services/lockout-policy.ts";
import { AesGcmOAuthStateSealer } from "./infrastructure/crypto/aes-gcm-oauth-state-sealer.ts";
import { Argon2PasswordHasher } from "./infrastructure/crypto/argon2-password-hasher.ts";
import { ConstantTimeSecretComparer } from "./infrastructure/crypto/constant-time-secret-comparer.ts";
import { RandomOpaqueTokenFactory } from "../../shared/infrastructure/crypto/random-opaque-token-factory.ts";
import { S256PkceGenerator } from "./infrastructure/crypto/s256-pkce-generator.ts";
import { JoseAccessTokens } from "./infrastructure/jose/jose-access-tokens.ts";
import { OpenIdClientGoogleIdentity } from "./infrastructure/openid/openid-client-google-identity.ts";
import { PrismaIdentityTransaction } from "./infrastructure/prisma/prisma-identity-transaction.ts";
import { PrismaIdentityLookupRepository } from "./infrastructure/prisma/repositories/prisma-identity-lookup.repository.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import {
  AUTH_HTTP_OPTIONS,
  AuthController,
  type AuthHttpOptions,
} from "./interface/http/controllers/auth.controller.ts";
import {
  GOOGLE_HTTP_OPTIONS,
  GoogleAuthController,
  type GoogleHttpOptions,
} from "./interface/http/controllers/google-auth.controller.ts";
import { IdentityRequestAuthenticator } from "./interface/http/guards/identity-request-authenticator.ts";

/** Test-only replacement for the binding that e2e tests cannot reach for real. */
export interface IdentityOverrides {
  googleIdentity?: GoogleIdentity;
}

// Only S4 signs and verifies access tokens, so these are fixed names, not settings.
const ACCESS_TOKEN_ISSUER = "vetoflux-control-plane";
const ACCESS_TOKEN_AUDIENCE = "vetoflux-dashboard";
const GOOGLE_ISSUER = new URL("https://accounts.google.com");
// Dashboard pages the sign-up emails link to (uiux.md P33 reads `#token=`; the login page).
const SIGNUP_COMPLETE_PATH = "/signup/complete";
const LOGIN_PATH = "/login";

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const OPAQUE_TOKENS = Symbol("OpaqueTokenFactory");
const ACCESS_TOKENS = Symbol("AccessTokens");
const PASSWORD_HASHER = Symbol("PasswordHasher");
const PKCE_GENERATOR = Symbol("PkceGenerator");
const SECRET_COMPARER = Symbol("SecretComparer");
const OAUTH_STATE_SEALER = Symbol("OAuthStateSealer");
const GOOGLE_IDENTITY = Symbol("GoogleIdentity");
const IDENTITY_LOOKUP = Symbol("IdentityLookupRepository");
const IDENTITY_TRANSACTION = Symbol("IdentityTransaction");

@Module({
  controllers: [AuthController, GoogleAuthController],
  providers: [
    { provide: CLOCK, useFactory: (): Clock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IdGenerator => new UuidV7IdGenerator() },
    {
      provide: OPAQUE_TOKENS,
      useFactory: (): OpaqueTokenFactory => new RandomOpaqueTokenFactory(),
    },
    { provide: PASSWORD_HASHER, useFactory: (): PasswordHasher => new Argon2PasswordHasher() },
    { provide: PKCE_GENERATOR, useFactory: (): PkceGenerator => new S256PkceGenerator() },
    {
      provide: SECRET_COMPARER,
      useFactory: (): SecretComparer => new ConstantTimeSecretComparer(),
    },
    {
      // One instance is both the signer and the verifier, so both use the same key and claims.
      provide: ACCESS_TOKENS,
      useFactory: (config: ControlPlaneConfig, clock: Clock, ids: IdGenerator): JoseAccessTokens =>
        new JoseAccessTokens(
          {
            signingKey: keyBytes(config, "ACCESS_TOKEN_SIGNING_KEY"),
            issuer: ACCESS_TOKEN_ISSUER,
            audience: ACCESS_TOKEN_AUDIENCE,
            ttlSeconds: config.ACCESS_TOKEN_TTL_SECONDS,
          },
          clock,
          ids,
        ),
      inject: [CONFIG, CLOCK, ID_GENERATOR],
    },
    {
      provide: OAUTH_STATE_SEALER,
      useFactory: (config: ControlPlaneConfig): OAuthStateSealer =>
        new AesGcmOAuthStateSealer(keyBytes(config, "OAUTH_STATE_KEY")),
      inject: [CONFIG],
    },
    {
      provide: GOOGLE_IDENTITY,
      useFactory: (config: ControlPlaneConfig): GoogleIdentity =>
        new OpenIdClientGoogleIdentity({
          issuer: GOOGLE_ISSUER,
          clientId: config.GOOGLE_CLIENT_ID,
          clientSecret: config.GOOGLE_CLIENT_SECRET.reveal(),
          redirectUri: config.GOOGLE_REDIRECT_URI,
        }),
      inject: [CONFIG],
    },
    {
      provide: IDENTITY_LOOKUP,
      useFactory: (prisma: PrismaClient): IdentityLookupRepository =>
        new PrismaIdentityLookupRepository(prisma),
      inject: [PRISMA_CLIENT],
    },
    {
      provide: IDENTITY_TRANSACTION,
      useFactory: (
        prisma: PrismaClient,
        config: ControlPlaneConfig,
        ids: IdGenerator,
      ): IdentityTransaction =>
        new PrismaIdentityTransaction(prisma, {
          emailPayloadKey: keyBytes(config, "EMAIL_PAYLOAD_KEY"),
          newId: () => ids.newId(),
        }),
      inject: [PRISMA_CLIENT, CONFIG, ID_GENERATOR],
    },
    {
      provide: AUTH_HTTP_OPTIONS,
      useFactory: (config: ControlPlaneConfig, clock: Clock): AuthHttpOptions => ({
        dashboardOrigin: config.DASHBOARD_ORIGIN,
        clock,
      }),
      inject: [CONFIG, CLOCK],
    },
    {
      provide: GOOGLE_HTTP_OPTIONS,
      useFactory: (config: ControlPlaneConfig): GoogleHttpOptions => ({
        dashboardOrigin: config.DASHBOARD_ORIGIN,
      }),
      inject: [CONFIG],
    },
    {
      provide: ISSUE_SESSION,
      useFactory: (
        tokens: OpaqueTokenFactory,
        accessTokens: JoseAccessTokens,
        ids: IdGenerator,
        clock: Clock,
      ): IssueSession => new IssueSessionUseCase({ tokens, accessTokens, ids, clock }),
      inject: [OPAQUE_TOKENS, ACCESS_TOKENS, ID_GENERATOR, CLOCK],
    },
    {
      provide: START_SIGN_UP,
      useFactory: (
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
        config: ControlPlaneConfig,
      ): StartSignUp =>
        new StartSignUpUseCase({
          transaction,
          tokens,
          ids,
          clock,
          settings: {
            dashboardOrigin: config.DASHBOARD_ORIGIN,
            signupCompletePath: SIGNUP_COMPLETE_PATH,
            loginPath: LOGIN_PATH,
          },
        }),
      inject: [IDENTITY_TRANSACTION, OPAQUE_TOKENS, ID_GENERATOR, CLOCK, CONFIG],
    },
    {
      provide: COMPLETE_SIGN_UP,
      useFactory: (
        transaction: IdentityTransaction,
        passwords: PasswordHasher,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
        issueSession: IssueSession,
      ): CompleteSignUp =>
        new CompleteSignUpUseCase({ transaction, passwords, tokens, ids, clock, issueSession }),
      inject: [
        IDENTITY_TRANSACTION,
        PASSWORD_HASHER,
        OPAQUE_TOKENS,
        ID_GENERATOR,
        CLOCK,
        ISSUE_SESSION,
      ],
    },
    {
      provide: SIGN_IN_WITH_PASSWORD,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        passwords: PasswordHasher,
        clock: Clock,
        issueSession: IssueSession,
      ): SignInWithPassword =>
        new SignInWithPasswordUseCase({
          lookup,
          transaction,
          passwords,
          clock,
          lockout: new LockoutPolicy(),
          issueSession,
        }),
      inject: [IDENTITY_LOOKUP, IDENTITY_TRANSACTION, PASSWORD_HASHER, CLOCK, ISSUE_SESSION],
    },
    {
      provide: REFRESH_SESSION,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        accessTokens: JoseAccessTokens,
        ids: IdGenerator,
        clock: Clock,
      ): RefreshSession =>
        new RefreshSessionUseCase({ lookup, transaction, tokens, accessTokens, ids, clock }),
      inject: [
        IDENTITY_LOOKUP,
        IDENTITY_TRANSACTION,
        OPAQUE_TOKENS,
        ACCESS_TOKENS,
        ID_GENERATOR,
        CLOCK,
      ],
    },
    {
      provide: SIGN_OUT,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        clock: Clock,
      ): SignOut => new SignOutUseCase({ lookup, transaction, tokens, clock }),
      inject: [IDENTITY_LOOKUP, IDENTITY_TRANSACTION, OPAQUE_TOKENS, CLOCK],
    },
    {
      provide: AUTHENTICATE_ACCESS_TOKEN,
      useFactory: (verifier: JoseAccessTokens): AuthenticateAccessToken =>
        new AuthenticateAccessTokenUseCase({ verifier }),
      inject: [ACCESS_TOKENS],
    },
    {
      provide: GET_USER_PROFILE,
      useFactory: (transaction: IdentityTransaction): GetUserProfile =>
        new GetUserProfileUseCase({ transaction }),
      inject: [IDENTITY_TRANSACTION],
    },
    {
      provide: START_GOOGLE_SIGN_IN,
      useFactory: (
        google: GoogleIdentity,
        pkce: PkceGenerator,
        sealer: OAuthStateSealer,
        tokens: OpaqueTokenFactory,
        clock: Clock,
      ): StartGoogleSignIn => new StartGoogleSignInUseCase({ google, pkce, sealer, tokens, clock }),
      inject: [GOOGLE_IDENTITY, PKCE_GENERATOR, OAUTH_STATE_SEALER, OPAQUE_TOKENS, CLOCK],
    },
    {
      provide: COMPLETE_GOOGLE_SIGN_IN,
      useFactory: (
        sealer: OAuthStateSealer,
        comparer: SecretComparer,
        google: GoogleIdentity,
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        ids: IdGenerator,
        clock: Clock,
        issueSession: IssueSession,
      ): CompleteGoogleSignIn =>
        new CompleteGoogleSignInUseCase({
          sealer,
          comparer,
          google,
          lookup,
          transaction,
          ids,
          clock,
          issueSession,
        }),
      inject: [
        OAUTH_STATE_SEALER,
        SECRET_COMPARER,
        GOOGLE_IDENTITY,
        IDENTITY_LOOKUP,
        IDENTITY_TRANSACTION,
        ID_GENERATOR,
        CLOCK,
        ISSUE_SESSION,
      ],
    },
    {
      provide: IdentityRequestAuthenticator,
      useFactory: (authenticate: AuthenticateAccessToken): IdentityRequestAuthenticator =>
        new IdentityRequestAuthenticator(authenticate),
      inject: [AUTHENTICATE_ACCESS_TOKEN],
    },
  ],
  exports: [AUTHENTICATE_ACCESS_TOKEN, GET_USER_PROFILE, IdentityRequestAuthenticator],
})
export class IdentityModule {
  /** IdentityModule with the given Google instead of the real adapter (tests). */
  static withOverrides(overrides: IdentityOverrides): DynamicModule {
    const providers: Provider[] = [];
    if (overrides.googleIdentity !== undefined) {
      providers.push({ provide: GOOGLE_IDENTITY, useValue: overrides.googleIdentity });
    }
    return { module: IdentityModule, providers };
  }
}
