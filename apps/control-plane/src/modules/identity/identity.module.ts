import { Module, type DynamicModule, type Provider } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import {
  PRISMA_CLIENT,
  TRANSACTION_SCOPE,
} from "../../shared/infrastructure/prisma/prisma.module.ts";
import type { PrismaTransactionScope } from "../../shared/infrastructure/prisma/transaction-scope.ts";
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
import { CheckAccountExistsUseCase } from "./application/use-cases/check-account-exists.use-case.ts";
import {
  CHECK_ACCOUNT_EXISTS,
  type CheckAccountExists,
} from "./application/ports/use-cases/check-account-exists.use-case.port.ts";
import { RegisterInvitedUserUseCase } from "./application/use-cases/register-invited-user.use-case.ts";
import {
  REGISTER_INVITED_USER,
  type RegisterInvitedUser,
} from "./application/ports/use-cases/register-invited-user.use-case.port.ts";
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
import { RequestPasswordResetUseCase } from "./application/use-cases/request-password-reset.use-case.ts";
import {
  REQUEST_PASSWORD_RESET,
  type RequestPasswordReset,
} from "./application/ports/use-cases/request-password-reset.use-case.port.ts";
import { ResetPasswordUseCase } from "./application/use-cases/reset-password.use-case.ts";
import {
  RESET_PASSWORD,
  type ResetPassword,
} from "./application/ports/use-cases/reset-password.use-case.port.ts";
import { UpdateUserProfileUseCase } from "./application/use-cases/update-user-profile.use-case.ts";
import {
  UPDATE_USER_PROFILE,
  type UpdateUserProfile,
} from "./application/ports/use-cases/update-user-profile.use-case.port.ts";
import type { Delay } from "./application/ports/services/delay.port.ts";
import type {
  RateLimiter,
  RateLimitSetting,
} from "./application/ports/services/rate-limiter.port.ts";
import { LockoutPolicy } from "./domain/services/lockout-policy.ts";
import { AesGcmOAuthStateSealer } from "./infrastructure/services/crypto/aes-gcm-oauth-state-sealer.ts";
import { Argon2PasswordHasher } from "./infrastructure/services/crypto/argon2-password-hasher.ts";
import { ConstantTimeSecretComparer } from "./infrastructure/services/crypto/constant-time-secret-comparer.ts";
import { RandomOpaqueTokenFactory } from "../../shared/infrastructure/crypto/random-opaque-token-factory.ts";
import { S256PkceGenerator } from "./infrastructure/services/crypto/s256-pkce-generator.ts";
import { JoseAccessTokens } from "./infrastructure/services/jose/jose-access-tokens.ts";
import { OpenIdClientGoogleIdentity } from "./infrastructure/services/openid/openid-client-google-identity.ts";
import { PrismaIdentityTransaction } from "./infrastructure/repositories/prisma/prisma-identity-transaction.ts";
import { PrismaIdentityLookupRepository } from "./infrastructure/repositories/prisma-identity-lookup.repository.ts";
import { PrismaRateLimiter } from "../../shared/infrastructure/prisma/prisma-rate-limiter.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { TimerDelay } from "../../shared/infrastructure/system/timer-delay.ts";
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
import { PasswordController } from "./interface/http/controllers/password.controller.ts";
import { ProfileController } from "./interface/http/controllers/profile.controller.ts";
import { IdentityRequestAuthenticator } from "./interface/http/guards/identity-request-authenticator.ts";

export interface IdentityOverrides {
  googleIdentity?: GoogleIdentity;
}

const ACCESS_TOKEN_ISSUER = "vetoflux-control-plane";
const ACCESS_TOKEN_AUDIENCE = "vetoflux-dashboard";
const GOOGLE_ISSUER = new URL("https://accounts.google.com");
const SIGNUP_COMPLETE_PATH = "/signup/complete";
const LOGIN_PATH = "/login";
const RESET_PASSWORD_PATH = "/reset-password";
const PASSWORD_FORGOT_PER_EMAIL: RateLimitSetting = { limit: 3, windowSeconds: 3600 };
const PASSWORD_FORGOT_PER_IP: RateLimitSetting = { limit: 20, windowSeconds: 3600 };
const PASSWORD_RESET_PER_IP: RateLimitSetting = { limit: 20, windowSeconds: 3600 };
// Security: forgot answers no sooner than this, so timing does not reveal an account.
const FORGOT_MIN_RESPONSE_MS = 400;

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
const RATE_LIMITER = Symbol("RateLimiter");
const DELAY = Symbol("Delay");

@Module({
  controllers: [AuthController, GoogleAuthController, PasswordController, ProfileController],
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
        scope: PrismaTransactionScope,
      ): IdentityTransaction =>
        new PrismaIdentityTransaction(
          prisma,
          {
            emailPayloadKey: keyBytes(config, "EMAIL_PAYLOAD_KEY"),
            newId: () => ids.newId(),
          },
          scope,
        ),
      inject: [PRISMA_CLIENT, CONFIG, ID_GENERATOR, TRANSACTION_SCOPE],
    },
    {
      provide: RATE_LIMITER,
      useFactory: (prisma: PrismaClient, clock: Clock): RateLimiter =>
        new PrismaRateLimiter(prisma, clock),
      inject: [PRISMA_CLIENT, CLOCK],
    },
    { provide: DELAY, useFactory: (): Delay => new TimerDelay() },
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
      provide: CHECK_ACCOUNT_EXISTS,
      useFactory: (lookup: IdentityLookupRepository): CheckAccountExists =>
        new CheckAccountExistsUseCase({ lookup }),
      inject: [IDENTITY_LOOKUP],
    },
    {
      provide: REGISTER_INVITED_USER,
      useFactory: (
        transaction: IdentityTransaction,
        lookup: IdentityLookupRepository,
        passwords: PasswordHasher,
        ids: IdGenerator,
        clock: Clock,
        issueSession: IssueSession,
      ): RegisterInvitedUser =>
        new RegisterInvitedUserUseCase({
          transaction,
          lookup,
          passwords,
          ids,
          clock,
          issueSession,
        }),
      inject: [
        IDENTITY_TRANSACTION,
        IDENTITY_LOOKUP,
        PASSWORD_HASHER,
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
      provide: REQUEST_PASSWORD_RESET,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        rateLimiter: RateLimiter,
        delay: Delay,
        ids: IdGenerator,
        clock: Clock,
        config: ControlPlaneConfig,
      ): RequestPasswordReset =>
        new RequestPasswordResetUseCase({
          lookup,
          transaction,
          tokens,
          rateLimiter,
          delay,
          ids,
          clock,
          settings: {
            dashboardOrigin: config.DASHBOARD_ORIGIN,
            resetPasswordPath: RESET_PASSWORD_PATH,
            perEmail: PASSWORD_FORGOT_PER_EMAIL,
            perIp: PASSWORD_FORGOT_PER_IP,
            minResponseMs: FORGOT_MIN_RESPONSE_MS,
          },
        }),
      inject: [
        IDENTITY_LOOKUP,
        IDENTITY_TRANSACTION,
        OPAQUE_TOKENS,
        RATE_LIMITER,
        DELAY,
        ID_GENERATOR,
        CLOCK,
        CONFIG,
      ],
    },
    {
      provide: RESET_PASSWORD,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        passwords: PasswordHasher,
        rateLimiter: RateLimiter,
        ids: IdGenerator,
        clock: Clock,
      ): ResetPassword =>
        new ResetPasswordUseCase({
          lookup,
          transaction,
          tokens,
          passwords,
          rateLimiter,
          ids,
          clock,
          settings: { perIp: PASSWORD_RESET_PER_IP },
        }),
      inject: [
        IDENTITY_LOOKUP,
        IDENTITY_TRANSACTION,
        OPAQUE_TOKENS,
        PASSWORD_HASHER,
        RATE_LIMITER,
        ID_GENERATOR,
        CLOCK,
      ],
    },
    {
      provide: UPDATE_USER_PROFILE,
      useFactory: (transaction: IdentityTransaction): UpdateUserProfile =>
        new UpdateUserProfileUseCase({ transaction }),
      inject: [IDENTITY_TRANSACTION],
    },
    {
      provide: IdentityRequestAuthenticator,
      useFactory: (authenticate: AuthenticateAccessToken): IdentityRequestAuthenticator =>
        new IdentityRequestAuthenticator(authenticate),
      inject: [AUTHENTICATE_ACCESS_TOKEN],
    },
  ],
  exports: [
    AUTHENTICATE_ACCESS_TOKEN,
    GET_USER_PROFILE,
    CHECK_ACCOUNT_EXISTS,
    REGISTER_INVITED_USER,
    IdentityRequestAuthenticator,
  ],
})
export class IdentityModule {
  static withOverrides(overrides: IdentityOverrides): DynamicModule {
    const providers: Provider[] = [];
    if (overrides.googleIdentity !== undefined) {
      providers.push({ provide: GOOGLE_IDENTITY, useValue: overrides.googleIdentity });
    }
    return { module: IdentityModule, providers };
  }
}
