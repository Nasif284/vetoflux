import { Inject, Module, type DynamicModule, type OnApplicationShutdown } from "@nestjs/common";
import type { Secret } from "@vetoflux/config";
import { localKeyProvider } from "@vetoflux/crypto";
import type { Logger } from "@vetoflux/logger";
import { createPrismaClient } from "../../infrastructure/prisma/create-prisma-client.ts";
import { AuthenticateAccessToken } from "./application/use-cases/authenticate-access-token.ts";
import { AuthorizeWorkspaceAction } from "./application/use-cases/authorize-workspace-action.ts";
import { RefreshSession } from "./application/use-cases/refresh-session.ts";
import { ResendVerificationEmail } from "./application/use-cases/resend-verification-email.ts";
import { SignInWithPassword } from "./application/use-cases/sign-in-with-password.ts";
import { SignOut } from "./application/use-cases/sign-out.ts";
import { SignUp } from "./application/use-cases/sign-up.ts";
import { StartSession } from "./application/use-cases/start-session.ts";
import { VerifyEmail } from "./application/use-cases/verify-email.ts";
import { Argon2PasswordHasher } from "./infrastructure/crypto/argon2-password-hasher.ts";
import { RandomTokenFactory } from "./infrastructure/crypto/random-token-factory.ts";
import { JoseAccessTokens } from "./infrastructure/jwt/jose-access-tokens.ts";
import { PinoSecurityEventLog } from "./infrastructure/logging/pino-security-event-log.ts";
import { NoMembershipReader } from "./infrastructure/no-membership-reader.ts";
import { PrismaIdentityUnitOfWork } from "./infrastructure/prisma/prisma-identity-unit-of-work.ts";
import { SystemClock } from "./infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "./infrastructure/system/uuidv7-id-generator.ts";
import { AuthController } from "./interface/http/auth.controller.ts";
import {
  AUTH_HTTP_CONFIG,
  REFRESH_SESSION,
  RESEND_VERIFICATION_EMAIL,
  SIGN_IN_WITH_PASSWORD,
  SIGN_OUT,
  SIGN_UP,
  VERIFY_EMAIL,
} from "./interface/http/identity-http.tokens.ts";

export interface IdentitySettings {
  /** The s4_app login (no BYPASSRLS), so row-level security always applies. */
  readonly databaseUrl: Secret;
  readonly dashboardOrigin: string;
  readonly apiPublicUrl: string;
  readonly jwtSigningKey: Uint8Array;
  readonly emailPayloadKey: Uint8Array;
  readonly logger: Logger;
}

/** The identity module's use cases, built on the real adapters, and a way to release them. */
export interface Identity {
  readonly signUp: SignUp;
  readonly signIn: SignInWithPassword;
  readonly refreshSession: RefreshSession;
  readonly signOut: SignOut;
  readonly verifyEmail: VerifyEmail;
  readonly resendVerificationEmail: ResendVerificationEmail;
  readonly authenticateAccessToken: AuthenticateAccessToken;
  readonly authorizeWorkspaceAction: AuthorizeWorkspaceAction;
  /** Closes the database pool. */
  close(): Promise<void>;
}

/**
 * The module's composition root: the only place that knows which adapter implements which
 * port (docs/architecture/service-layouts.md). Wired by hand, once: no lookup per request.
 */
export function buildIdentity(settings: IdentitySettings): Identity {
  const prisma = createPrismaClient(settings.databaseUrl.reveal());
  const ids = new UuidV7IdGenerator();
  const clock = new SystemClock();
  const tokens = new RandomTokenFactory();
  const hasher = new Argon2PasswordHasher();
  const events = new PinoSecurityEventLog(settings.logger);
  const accessTokens = new JoseAccessTokens({
    signingKey: settings.jwtSigningKey,
    issuer: settings.apiPublicUrl,
    ids,
  });
  const db = new PrismaIdentityUnitOfWork({
    prisma,
    ids,
    emailPayloadKeys: localKeyProvider(settings.emailPayloadKey),
  });
  const startSession = new StartSession({ tokens, ids, accessTokens });
  const dashboardOrigin = settings.dashboardOrigin;

  return {
    signUp: new SignUp({ db, hasher, tokens, ids, clock, startSession, dashboardOrigin }),
    signIn: new SignInWithPassword({ db, hasher, clock, startSession, events }),
    refreshSession: new RefreshSession({ db, tokens, ids, clock, accessTokens, events }),
    signOut: new SignOut({ db, tokens, clock }),
    verifyEmail: new VerifyEmail({ db, tokens, clock }),
    resendVerificationEmail: new ResendVerificationEmail({
      db,
      tokens,
      ids,
      clock,
      dashboardOrigin,
    }),
    authenticateAccessToken: new AuthenticateAccessToken({ verifier: accessTokens, clock }),
    authorizeWorkspaceAction: new AuthorizeWorkspaceAction({
      memberships: new NoMembershipReader(),
      events,
    }),
    close: () => prisma.$disconnect(),
  };
}

const IDENTITY = Symbol("IDENTITY");

/** Closes the database pool when the app closes (`app.close()`, or SIGTERM with shutdown hooks). */
class IdentityShutdown implements OnApplicationShutdown {
  readonly #identity: Identity;

  constructor(@Inject(IDENTITY) identity: Identity) {
    this.#identity = identity;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#identity.close();
  }
}

@Module({})
export class IdentityModule {
  static register(identity: Identity, settings: { dashboardOrigin: string }): DynamicModule {
    return {
      module: IdentityModule,
      controllers: [AuthController],
      providers: [
        { provide: IDENTITY, useValue: identity },
        IdentityShutdown,
        { provide: AUTH_HTTP_CONFIG, useValue: { dashboardOrigin: settings.dashboardOrigin } },
        { provide: SIGN_UP, useValue: identity.signUp },
        { provide: SIGN_IN_WITH_PASSWORD, useValue: identity.signIn },
        { provide: REFRESH_SESSION, useValue: identity.refreshSession },
        { provide: SIGN_OUT, useValue: identity.signOut },
        { provide: VERIFY_EMAIL, useValue: identity.verifyEmail },
        { provide: RESEND_VERIFICATION_EMAIL, useValue: identity.resendVerificationEmail },
      ],
    };
  }
}
