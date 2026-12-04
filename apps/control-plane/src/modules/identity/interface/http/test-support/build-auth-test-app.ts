import "reflect-metadata";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { AuthModule } from "../../../../../auth/auth.module.ts";
import { configureHttpApp, createFastifyAdapter } from "../../../../../shared/http/http-app.ts";
import { AuthenticateAccessToken } from "../../../application/use-cases/authenticate-access-token.ts";
import { AuthorizeWorkspaceAction } from "../../../application/use-cases/authorize-workspace-action.ts";
import { RefreshSession } from "../../../application/use-cases/refresh-session.ts";
import { ResendVerificationEmail } from "../../../application/use-cases/resend-verification-email.ts";
import { SignInWithPassword } from "../../../application/use-cases/sign-in-with-password.ts";
import { SignOut } from "../../../application/use-cases/sign-out.ts";
import { SignUp } from "../../../application/use-cases/sign-up.ts";
import { StartSession } from "../../../application/use-cases/start-session.ts";
import { VerifyEmail } from "../../../application/use-cases/verify-email.ts";
import { FakeAccessTokens } from "../../../test/fakes/fake-access-tokens.ts";
import { FakeMembershipReader } from "../../../test/fakes/fake-membership-reader.ts";
import { FakePasswordHasher } from "../../../test/fakes/fake-password-hasher.ts";
import { FakeSecureTokenFactory } from "../../../test/fakes/fake-secure-token-factory.ts";
import { FixedClock } from "../../../test/fakes/fixed-clock.ts";
import { InMemoryIdentityDb } from "../../../test/fakes/in-memory-identity-db.ts";
import { RecordingSecurityEventLog } from "../../../test/fakes/recording-security-event-log.ts";
import { SequentialIdGenerator } from "../../../test/fakes/sequential-id-generator.ts";
import { AuthController } from "../auth.controller.ts";
import {
  AUTH_HTTP_CONFIG,
  REFRESH_SESSION,
  RESEND_VERIFICATION_EMAIL,
  SIGN_IN_WITH_PASSWORD,
  SIGN_OUT,
  SIGN_UP,
  VERIFY_EMAIL,
} from "../identity-http.tokens.ts";

export const DASHBOARD = "http://localhost:5173";

export interface AuthTestApp {
  app: NestFastifyApplication;
  db: InMemoryIdentityDb;
  /** Every log line written by the app, parsed from JSON. */
  logLines: () => Record<string, unknown>[];
  /** The raw text of every log line, for "this value is not in the logs" checks. */
  rawLogText: () => string;
}

/**
 * Builds the real AuthController with the real use cases on in-memory fakes. Pass a different
 * `db` to make storage fail.
 */
export async function buildAuthTestApp(
  options: { db?: InMemoryIdentityDb } = {},
): Promise<AuthTestApp> {
  const db = options.db ?? new InMemoryIdentityDb();
  const hasher = new FakePasswordHasher();
  const tokens = new FakeSecureTokenFactory();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(new Date("2026-12-04T10:00:00.000Z"));
  const accessTokens = new FakeAccessTokens();
  const events = new RecordingSecurityEventLog();
  const startSession = new StartSession({ tokens, ids, accessTokens });

  const lines: string[] = [];
  const logger = createLogger({
    service: "control-plane-test",
    level: "info",
    destination: { write: (line: string) => void lines.push(line) },
  });

  const moduleRef = await Test.createTestingModule({
    imports: [
      AuthModule.register({
        authenticateAccessToken: new AuthenticateAccessToken({ verifier: accessTokens, clock }),
        authorizeWorkspaceAction: new AuthorizeWorkspaceAction({
          memberships: new FakeMembershipReader(),
          events,
        }),
      }),
    ],
    controllers: [AuthController],
    providers: [
      { provide: AUTH_HTTP_CONFIG, useValue: { dashboardOrigin: DASHBOARD } },
      {
        provide: SIGN_UP,
        useValue: new SignUp({
          db,
          hasher,
          tokens,
          ids,
          clock,
          startSession,
          dashboardOrigin: DASHBOARD,
        }),
      },
      {
        provide: SIGN_IN_WITH_PASSWORD,
        useValue: new SignInWithPassword({ db, hasher, clock, startSession, events }),
      },
      {
        provide: REFRESH_SESSION,
        useValue: new RefreshSession({ db, tokens, ids, clock, accessTokens, events }),
      },
      { provide: SIGN_OUT, useValue: new SignOut({ db, tokens, clock }) },
      { provide: VERIFY_EMAIL, useValue: new VerifyEmail({ db, tokens, clock }) },
      {
        provide: RESEND_VERIFICATION_EMAIL,
        useValue: new ResendVerificationEmail({
          db,
          tokens,
          ids,
          clock,
          dashboardOrigin: DASHBOARD,
        }),
      },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter());
  await configureHttpApp(app, { logger });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return {
    app,
    db,
    logLines: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
    rawLogText: () => lines.join("\n"),
  };
}
