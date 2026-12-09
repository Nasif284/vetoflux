import { Module, type ModuleMetadata } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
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
import { IdentityModule } from "./identity.module.ts";
import { AuthController } from "./interface/http/controllers/auth.controller.ts";
import { EmailVerificationController } from "./interface/http/controllers/email-verification.controller.ts";
import { GoogleAuthController } from "./interface/http/controllers/google-auth.controller.ts";

const EXPORTED_AUTHENTICATE = Symbol("ExportedAuthenticate");
const EXPORTED_AUTHORIZE = Symbol("ExportedAuthorize");

/** Another module that needs the two exported use cases through IdentityModule's exports. */
@Module({
  imports: [IdentityModule],
  providers: [
    {
      provide: EXPORTED_AUTHENTICATE,
      useFactory: (useCase: AuthenticateAccessToken) => useCase,
      inject: [AuthenticateAccessToken],
    },
    {
      provide: EXPORTED_AUTHORIZE,
      useFactory: (useCase: AuthorizeWorkspaceAction) => useCase,
      inject: [AuthorizeWorkspaceAction],
    },
  ],
})
class ConsumerModule {}

const USE_CASES = [
  IssueSession,
  SignUpWithPassword,
  SignInWithPassword,
  RefreshSession,
  SignOut,
  VerifyEmail,
  ResendVerificationEmail,
  AuthenticateAccessToken,
  AuthorizeWorkspaceAction,
  StartGoogleSignIn,
  CompleteGoogleSignIn,
] as const;

const CONTROLLERS = [AuthController, EmailVerificationController, GoogleAuthController] as const;

async function compile(...extra: NonNullable<ModuleMetadata["imports"]>): Promise<TestingModule> {
  // Prisma connects lazily, so compiling the module needs no database.
  return Test.createTestingModule({
    imports: [ConfigModule.forRoot(aConfig().build()), PrismaModule, IdentityModule, ...extra],
  }).compile();
}

describe("IdentityModule", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(USE_CASES.map((useCase) => [useCase.name, useCase] as const))(
    "provides %s",
    async (_name, useCase) => {
      const moduleRef = await compile();

      expect(moduleRef.get(useCase, { strict: false })).toBeInstanceOf(useCase);
      await moduleRef.close();
    },
  );

  it.each(CONTROLLERS.map((controller) => [controller.name, controller] as const))(
    "provides the %s",
    async (_name, controller) => {
      const moduleRef = await compile();

      expect(moduleRef.get(controller, { strict: false })).toBeInstanceOf(controller);
      await moduleRef.close();
    },
  );

  it("exports AuthenticateAccessToken and AuthorizeWorkspaceAction to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHENTICATE, { strict: false })).toBeInstanceOf(
      AuthenticateAccessToken,
    );
    expect(moduleRef.get(EXPORTED_AUTHORIZE, { strict: false })).toBeInstanceOf(
      AuthorizeWorkspaceAction,
    );
    await moduleRef.close();
  });

  it("denies every workspace action because there are no memberships yet", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authorize = moduleRef.get<AuthorizeWorkspaceAction>(EXPORTED_AUTHORIZE, {
      strict: false,
    });

    for (const action of authorize.knownActions()) {
      await expect(
        authorize.execute({
          userId: "0192f0c2-7a3e-7c1d-8f00-ba0987654321",
          workspaceId: "0192f0c2-7a3e-7c1d-8f00-1234567890ab",
          action,
        }),
      ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    }
    await moduleRef.close();
  });

  it("rejects a garbage access token with VF_UNAUTHENTICATED", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authenticate = moduleRef.get<AuthenticateAccessToken>(EXPORTED_AUTHENTICATE, {
      strict: false,
    });

    await expect(authenticate.execute({ token: "not-a-real-token" })).rejects.toMatchObject({
      code: "VF_UNAUTHENTICATED",
    });
    await moduleRef.close();
  });

  it("does not reach the network while compiling (Google discovery is lazy)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const moduleRef = await compile();

    expect(fetchSpy).not.toHaveBeenCalled();
    await moduleRef.close();
  });
});
