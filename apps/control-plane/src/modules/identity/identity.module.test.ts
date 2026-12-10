import { Module, type ModuleMetadata } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { FakeGoogleIdentity } from "../../../test/fakes/identity/services/fake-google-identity.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { AuthenticateAccessToken } from "./application/use-cases/authenticate-access-token.use-case.ts";
import { CompleteSignUp } from "./application/use-cases/complete-sign-up.use-case.ts";
import { CompleteGoogleSignIn } from "./application/use-cases/complete-google-sign-in.use-case.ts";
import { GetUserProfile } from "./application/use-cases/get-user-profile.use-case.ts";
import { IssueSession } from "./application/use-cases/issue-session.use-case.ts";
import { RefreshSession } from "./application/use-cases/refresh-session.use-case.ts";
import { SignInWithPassword } from "./application/use-cases/sign-in-with-password.use-case.ts";
import { SignOut } from "./application/use-cases/sign-out.use-case.ts";
import { StartGoogleSignIn } from "./application/use-cases/start-google-sign-in.use-case.ts";
import { StartSignUp } from "./application/use-cases/start-sign-up.use-case.ts";
import { IdentityModule } from "./identity.module.ts";
import * as identityIndex from "./index.ts";
import { IdentityRequestAuthenticator } from "./interface/http/guards/identity-request-authenticator.ts";
import { AuthController } from "./interface/http/controllers/auth.controller.ts";
import { GoogleAuthController } from "./interface/http/controllers/google-auth.controller.ts";

const EXPORTED_AUTHENTICATE = Symbol("ExportedAuthenticate");
const EXPORTED_AUTHENTICATOR_ADAPTER = Symbol("ExportedAuthenticatorAdapter");

/** Another module that needs the exported use case and adapter through IdentityModule's exports. */
@Module({
  imports: [IdentityModule],
  providers: [
    {
      provide: EXPORTED_AUTHENTICATE,
      useFactory: (useCase: AuthenticateAccessToken) => useCase,
      inject: [AuthenticateAccessToken],
    },
    {
      provide: EXPORTED_AUTHENTICATOR_ADAPTER,
      useFactory: (adapter: IdentityRequestAuthenticator) => adapter,
      inject: [IdentityRequestAuthenticator],
    },
  ],
})
class ConsumerModule {}

const USE_CASES = [
  IssueSession,
  StartSignUp,
  CompleteSignUp,
  SignInWithPassword,
  RefreshSession,
  SignOut,
  AuthenticateAccessToken,
  StartGoogleSignIn,
  CompleteGoogleSignIn,
  GetUserProfile,
] as const;

const CONTROLLERS = [AuthController, GoogleAuthController] as const;

async function compile(...extra: NonNullable<ModuleMetadata["imports"]>): Promise<TestingModule> {
  // Prisma connects lazily, so compiling the module needs no database.
  return Test.createTestingModule({
    imports: [ConfigModule.forRoot(aConfig().build()), PrismaModule, IdentityModule, ...extra],
  }).compile();
}

// Without the plain IdentityModule next to it, so a lookup cannot find the unmodified providers.
async function compileOnly(
  ...imports: NonNullable<ModuleMetadata["imports"]>
): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [ConfigModule.forRoot(aConfig().build()), PrismaModule, ...imports],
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

  it("provides exactly the two controllers, with no email-verification controller", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", IdentityModule);

    expect(controllers).toEqual([AuthController, GoogleAuthController]);
  });

  it("index.ts exports StartSignUp and CompleteSignUp, not the removed sign-up use cases", () => {
    expect(identityIndex.StartSignUp).toBe(StartSignUp);
    expect(identityIndex.CompleteSignUp).toBe(CompleteSignUp);
    const exported = Object.keys(identityIndex);
    expect(exported).not.toContain("SignUpWithPassword");
    expect(exported).not.toContain("VerifyEmail");
    expect(exported).not.toContain("ResendVerificationEmail");
  });

  it("index.ts exports GetUserProfile", () => {
    expect(identityIndex.GetUserProfile).toBe(GetUserProfile);
  });

  it("exports AuthenticateAccessToken to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHENTICATE, { strict: false })).toBeInstanceOf(
      AuthenticateAccessToken,
    );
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

  it("provides the IdentityRequestAuthenticator", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(IdentityRequestAuthenticator, { strict: false })).toBeInstanceOf(
      IdentityRequestAuthenticator,
    );
    await moduleRef.close();
  });

  it("exports the IdentityRequestAuthenticator to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHENTICATOR_ADAPTER, { strict: false })).toBeInstanceOf(
      IdentityRequestAuthenticator,
    );
    await moduleRef.close();
  });

  it("withOverrides({ googleIdentity }) makes StartGoogleSignIn use that Google", async () => {
    const googleIdentity = new FakeGoogleIdentity();
    const moduleRef = await compileOnly(IdentityModule.withOverrides({ googleIdentity }));
    const start = moduleRef.get(StartGoogleSignIn, { strict: false });

    const result = await start.execute({ returnTo: "/" });

    expect(result.authorizationUrl.startsWith("https://accounts.google.test/auth?")).toBe(true);
    expect(googleIdentity.authorizationRequests).toHaveLength(1);
    await moduleRef.close();
  });

  it("does not reach the network while compiling (Google discovery is lazy)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const moduleRef = await compile();

    expect(fetchSpy).not.toHaveBeenCalled();
    await moduleRef.close();
  });
});
