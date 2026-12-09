import { Module, type DynamicModule, type Provider } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import type { IdentityLookupRepository } from "./application/ports/repositories/identity-lookup.repository.port.ts";
import type { MembershipRepository } from "./application/ports/repositories/membership.repository.port.ts";
import type { Clock } from "./application/ports/services/clock.port.ts";
import type { GoogleIdentity } from "./application/ports/services/google-identity.port.ts";
import type { IdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { IdentityTransaction } from "./application/ports/services/identity-transaction.port.ts";
import type { OAuthStateSealer } from "./application/ports/services/oauth-state-sealer.port.ts";
import type { OpaqueTokenFactory } from "./application/ports/services/opaque-token-factory.port.ts";
import type { PasswordHasher } from "./application/ports/services/password-hasher.port.ts";
import type { PkceGenerator } from "./application/ports/services/pkce-generator.port.ts";
import type { SecretComparer } from "./application/ports/services/secret-comparer.port.ts";
import { AuthenticateAccessToken } from "./application/use-cases/authenticate-access-token.use-case.ts";
import { AuthorizeWorkspaceAction } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import { CompleteGoogleSignIn } from "./application/use-cases/complete-google-sign-in.use-case.ts";
import { IssueSession } from "./application/use-cases/issue-session.use-case.ts";
import { RefreshSession } from "./application/use-cases/refresh-session.use-case.ts";
import { ResendVerificationEmail } from "./application/use-cases/resend-verification-email.use-case.ts";
import { SignInWithPassword } from "./application/use-cases/sign-in-with-password.use-case.ts";
import { SignOut } from "./application/use-cases/sign-out.use-case.ts";
import { SignUpWithPassword } from "./application/use-cases/sign-up-with-password.use-case.ts";
import { StartGoogleSignIn } from "./application/use-cases/start-google-sign-in.use-case.ts";
import { VerifyEmail } from "./application/use-cases/verify-email.use-case.ts";
import { LockoutPolicy } from "./domain/services/lockout-policy.ts";
import { RolePermissions } from "./domain/services/role-permissions.ts";
import { AesGcmOAuthStateSealer } from "./infrastructure/crypto/aes-gcm-oauth-state-sealer.ts";
import { Argon2PasswordHasher } from "./infrastructure/crypto/argon2-password-hasher.ts";
import { ConstantTimeSecretComparer } from "./infrastructure/crypto/constant-time-secret-comparer.ts";
import { RandomOpaqueTokenFactory } from "./infrastructure/crypto/random-opaque-token-factory.ts";
import { S256PkceGenerator } from "./infrastructure/crypto/s256-pkce-generator.ts";
import { JoseAccessTokens } from "./infrastructure/jose/jose-access-tokens.ts";
import { OpenIdClientGoogleIdentity } from "./infrastructure/openid/openid-client-google-identity.ts";
import { NoMembershipsRepository } from "./infrastructure/placeholder/no-memberships.repository.ts";
import { PrismaIdentityTransaction } from "./infrastructure/prisma/prisma-identity-transaction.ts";
import { PrismaIdentityLookupRepository } from "./infrastructure/prisma/repositories/prisma-identity-lookup.repository.ts";
import { SystemClock } from "./infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "./infrastructure/system/uuidv7-id-generator.ts";
import {
  AUTH_HTTP_OPTIONS,
  AuthController,
  type AuthHttpOptions,
} from "./interface/http/controllers/auth.controller.ts";
import { EmailVerificationController } from "./interface/http/controllers/email-verification.controller.ts";
import {
  GOOGLE_HTTP_OPTIONS,
  GoogleAuthController,
  type GoogleHttpOptions,
} from "./interface/http/controllers/google-auth.controller.ts";
import { IdentityRequestAuthenticator } from "./interface/http/guards/identity-request-authenticator.ts";
import { IdentityWorkspaceAuthorizer } from "./interface/http/guards/identity-workspace-authorizer.ts";

/** Test-only replacements for the two bindings that e2e tests cannot reach for real. */
export interface IdentityOverrides {
  memberships?: MembershipRepository;
  googleIdentity?: GoogleIdentity;
}

// Only S4 signs and verifies access tokens, so these are fixed names, not settings.
const ACCESS_TOKEN_ISSUER = "vetoflux-control-plane";
const ACCESS_TOKEN_AUDIENCE = "vetoflux-dashboard";
const GOOGLE_ISSUER = new URL("https://accounts.google.com");
// The dashboard page that reads `?token=` and calls POST /auth/email/verify (uiux.md P33).
const VERIFY_EMAIL_PATH = "/verify-email";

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
const MEMBERSHIPS = Symbol("MembershipRepository");

@Module({
  controllers: [AuthController, EmailVerificationController, GoogleAuthController],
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
    { provide: MEMBERSHIPS, useFactory: (): MembershipRepository => new NoMembershipsRepository() },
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
      provide: IssueSession,
      useFactory: (
        tokens: OpaqueTokenFactory,
        accessTokens: JoseAccessTokens,
        ids: IdGenerator,
        clock: Clock,
      ): IssueSession => new IssueSession({ tokens, accessTokens, ids, clock }),
      inject: [OPAQUE_TOKENS, ACCESS_TOKENS, ID_GENERATOR, CLOCK],
    },
    {
      provide: SignUpWithPassword,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        passwords: PasswordHasher,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
        issueSession: IssueSession,
        config: ControlPlaneConfig,
      ): SignUpWithPassword =>
        new SignUpWithPassword({
          lookup,
          transaction,
          passwords,
          tokens,
          ids,
          clock,
          issueSession,
          settings: {
            dashboardOrigin: config.DASHBOARD_ORIGIN,
            verifyEmailPath: VERIFY_EMAIL_PATH,
          },
        }),
      inject: [
        IDENTITY_LOOKUP,
        IDENTITY_TRANSACTION,
        PASSWORD_HASHER,
        OPAQUE_TOKENS,
        ID_GENERATOR,
        CLOCK,
        IssueSession,
        CONFIG,
      ],
    },
    {
      provide: SignInWithPassword,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        passwords: PasswordHasher,
        clock: Clock,
        issueSession: IssueSession,
      ): SignInWithPassword =>
        new SignInWithPassword({
          lookup,
          transaction,
          passwords,
          clock,
          lockout: new LockoutPolicy(),
          issueSession,
        }),
      inject: [IDENTITY_LOOKUP, IDENTITY_TRANSACTION, PASSWORD_HASHER, CLOCK, IssueSession],
    },
    {
      provide: RefreshSession,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        accessTokens: JoseAccessTokens,
        ids: IdGenerator,
        clock: Clock,
      ): RefreshSession =>
        new RefreshSession({ lookup, transaction, tokens, accessTokens, ids, clock }),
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
      provide: SignOut,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        clock: Clock,
      ): SignOut => new SignOut({ lookup, transaction, tokens, clock }),
      inject: [IDENTITY_LOOKUP, IDENTITY_TRANSACTION, OPAQUE_TOKENS, CLOCK],
    },
    {
      provide: VerifyEmail,
      useFactory: (
        lookup: IdentityLookupRepository,
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        clock: Clock,
      ): VerifyEmail => new VerifyEmail({ lookup, transaction, tokens, clock }),
      inject: [IDENTITY_LOOKUP, IDENTITY_TRANSACTION, OPAQUE_TOKENS, CLOCK],
    },
    {
      provide: ResendVerificationEmail,
      useFactory: (
        transaction: IdentityTransaction,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
        config: ControlPlaneConfig,
      ): ResendVerificationEmail =>
        new ResendVerificationEmail({
          transaction,
          tokens,
          ids,
          clock,
          settings: {
            dashboardOrigin: config.DASHBOARD_ORIGIN,
            verifyEmailPath: VERIFY_EMAIL_PATH,
          },
        }),
      inject: [IDENTITY_TRANSACTION, OPAQUE_TOKENS, ID_GENERATOR, CLOCK, CONFIG],
    },
    {
      provide: AuthenticateAccessToken,
      useFactory: (verifier: JoseAccessTokens): AuthenticateAccessToken =>
        new AuthenticateAccessToken({ verifier }),
      inject: [ACCESS_TOKENS],
    },
    {
      provide: AuthorizeWorkspaceAction,
      useFactory: (memberships: MembershipRepository): AuthorizeWorkspaceAction =>
        new AuthorizeWorkspaceAction({ memberships, permissions: new RolePermissions() }),
      inject: [MEMBERSHIPS],
    },
    {
      provide: StartGoogleSignIn,
      useFactory: (
        google: GoogleIdentity,
        pkce: PkceGenerator,
        sealer: OAuthStateSealer,
        tokens: OpaqueTokenFactory,
        clock: Clock,
      ): StartGoogleSignIn => new StartGoogleSignIn({ google, pkce, sealer, tokens, clock }),
      inject: [GOOGLE_IDENTITY, PKCE_GENERATOR, OAUTH_STATE_SEALER, OPAQUE_TOKENS, CLOCK],
    },
    {
      provide: CompleteGoogleSignIn,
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
        new CompleteGoogleSignIn({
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
        IssueSession,
      ],
    },
    {
      provide: IdentityRequestAuthenticator,
      useFactory: (authenticate: AuthenticateAccessToken): IdentityRequestAuthenticator =>
        new IdentityRequestAuthenticator(authenticate),
      inject: [AuthenticateAccessToken],
    },
    {
      provide: IdentityWorkspaceAuthorizer,
      useFactory: (authorize: AuthorizeWorkspaceAction): IdentityWorkspaceAuthorizer =>
        new IdentityWorkspaceAuthorizer(authorize),
      inject: [AuthorizeWorkspaceAction],
    },
  ],
  exports: [
    AuthenticateAccessToken,
    AuthorizeWorkspaceAction,
    IdentityRequestAuthenticator,
    IdentityWorkspaceAuthorizer,
  ],
})
export class IdentityModule {
  /** IdentityModule with the given memberships and Google instead of the real adapters (tests). */
  static withOverrides(overrides: IdentityOverrides): DynamicModule {
    const providers: Provider[] = [];
    if (overrides.memberships !== undefined) {
      providers.push({ provide: MEMBERSHIPS, useValue: overrides.memberships });
    }
    if (overrides.googleIdentity !== undefined) {
      providers.push({ provide: GOOGLE_IDENTITY, useValue: overrides.googleIdentity });
    }
    return { module: IdentityModule, providers };
  }
}
