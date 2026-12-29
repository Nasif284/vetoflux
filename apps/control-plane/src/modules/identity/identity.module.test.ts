import { Module, type ModuleMetadata } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { FakeGoogleIdentity } from "../../../test/fakes/identity/services/fake-google-identity.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import {
  AUTHENTICATE_ACCESS_TOKEN,
  type IAuthenticateAccessToken,
} from "./application/ports/use-cases/authenticate-access-token.use-case.port.ts";
import { AuthenticateAccessTokenUseCase } from "./application/use-cases/authenticate-access-token.use-case.ts";
import {
  CHECK_ACCOUNT_EXISTS,
  type ICheckAccountExists,
} from "./application/ports/use-cases/check-account-exists.use-case.port.ts";
import { CheckAccountExistsUseCase } from "./application/use-cases/check-account-exists.use-case.ts";
import {
  REGISTER_INVITED_USER,
  type IRegisterInvitedUser,
} from "./application/ports/use-cases/register-invited-user.use-case.port.ts";
import { RegisterInvitedUserUseCase } from "./application/use-cases/register-invited-user.use-case.ts";
import { COMPLETE_GOOGLE_SIGN_IN } from "./application/ports/use-cases/complete-google-sign-in.use-case.port.ts";
import { CompleteGoogleSignInUseCase } from "./application/use-cases/complete-google-sign-in.use-case.ts";
import { COMPLETE_SIGN_UP } from "./application/ports/use-cases/complete-sign-up.use-case.port.ts";
import { CompleteSignUpUseCase } from "./application/use-cases/complete-sign-up.use-case.ts";
import { GET_USER_PROFILE } from "./application/ports/use-cases/get-user-profile.use-case.port.ts";
import { GetUserProfileUseCase } from "./application/use-cases/get-user-profile.use-case.ts";
import { ISSUE_SESSION } from "./application/ports/use-cases/issue-session.use-case.port.ts";
import { IssueSessionUseCase } from "./application/use-cases/issue-session.use-case.ts";
import { REFRESH_SESSION } from "./application/ports/use-cases/refresh-session.use-case.port.ts";
import { RefreshSessionUseCase } from "./application/use-cases/refresh-session.use-case.ts";
import { SIGN_IN_WITH_PASSWORD } from "./application/ports/use-cases/sign-in-with-password.use-case.port.ts";
import { SignInWithPasswordUseCase } from "./application/use-cases/sign-in-with-password.use-case.ts";
import { SIGN_OUT } from "./application/ports/use-cases/sign-out.use-case.port.ts";
import { SignOutUseCase } from "./application/use-cases/sign-out.use-case.ts";
import {
  START_GOOGLE_SIGN_IN,
  type IStartGoogleSignIn,
} from "./application/ports/use-cases/start-google-sign-in.use-case.port.ts";
import { StartGoogleSignInUseCase } from "./application/use-cases/start-google-sign-in.use-case.ts";
import { START_SIGN_UP } from "./application/ports/use-cases/start-sign-up.use-case.port.ts";
import { StartSignUpUseCase } from "./application/use-cases/start-sign-up.use-case.ts";
import { REQUEST_PASSWORD_RESET } from "./application/ports/use-cases/request-password-reset.use-case.port.ts";
import { RequestPasswordResetUseCase } from "./application/use-cases/request-password-reset.use-case.ts";
import { RESET_PASSWORD } from "./application/ports/use-cases/reset-password.use-case.port.ts";
import { ResetPasswordUseCase } from "./application/use-cases/reset-password.use-case.ts";
import { UPDATE_USER_PROFILE } from "./application/ports/use-cases/update-user-profile.use-case.port.ts";
import { UpdateUserProfileUseCase } from "./application/use-cases/update-user-profile.use-case.ts";
import { IdentityModule } from "./identity.module.ts";
import * as identityIndex from "./index.ts";
import { IdentityRequestAuthenticator } from "./interface/http/guards/identity-request-authenticator.ts";
import { AuthController } from "./interface/http/controllers/auth.controller.ts";
import { GoogleAuthController } from "./interface/http/controllers/google-auth.controller.ts";
import { PasswordController } from "./interface/http/controllers/password.controller.ts";
import { ProfileController } from "./interface/http/controllers/profile.controller.ts";

const EXPORTED_AUTHENTICATE = Symbol("ExportedAuthenticate");
const EXPORTED_CHECK_ACCOUNT_EXISTS = Symbol("ExportedCheckAccountExists");
const EXPORTED_REGISTER_INVITED_USER = Symbol("ExportedRegisterInvitedUser");
const EXPORTED_AUTHENTICATOR_ADAPTER = Symbol("ExportedAuthenticatorAdapter");

@Module({
  imports: [IdentityModule],
  providers: [
    {
      provide: EXPORTED_AUTHENTICATE,
      useFactory: (useCase: IAuthenticateAccessToken) => useCase,
      inject: [AUTHENTICATE_ACCESS_TOKEN],
    },
    {
      provide: EXPORTED_CHECK_ACCOUNT_EXISTS,
      useFactory: (useCase: ICheckAccountExists) => useCase,
      inject: [CHECK_ACCOUNT_EXISTS],
    },
    {
      provide: EXPORTED_REGISTER_INVITED_USER,
      useFactory: (useCase: IRegisterInvitedUser) => useCase,
      inject: [REGISTER_INVITED_USER],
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
  ["IssueSession", ISSUE_SESSION, IssueSessionUseCase],
  ["StartSignUp", START_SIGN_UP, StartSignUpUseCase],
  ["CompleteSignUp", COMPLETE_SIGN_UP, CompleteSignUpUseCase],
  ["SignInWithPassword", SIGN_IN_WITH_PASSWORD, SignInWithPasswordUseCase],
  ["RefreshSession", REFRESH_SESSION, RefreshSessionUseCase],
  ["SignOut", SIGN_OUT, SignOutUseCase],
  ["AuthenticateAccessToken", AUTHENTICATE_ACCESS_TOKEN, AuthenticateAccessTokenUseCase],
  ["StartGoogleSignIn", START_GOOGLE_SIGN_IN, StartGoogleSignInUseCase],
  ["CompleteGoogleSignIn", COMPLETE_GOOGLE_SIGN_IN, CompleteGoogleSignInUseCase],
  ["GetUserProfile", GET_USER_PROFILE, GetUserProfileUseCase],
  ["CheckAccountExists", CHECK_ACCOUNT_EXISTS, CheckAccountExistsUseCase],
  ["RegisterInvitedUser", REGISTER_INVITED_USER, RegisterInvitedUserUseCase],
  ["RequestPasswordReset", REQUEST_PASSWORD_RESET, RequestPasswordResetUseCase],
  ["ResetPassword", RESET_PASSWORD, ResetPasswordUseCase],
  ["UpdateUserProfile", UPDATE_USER_PROFILE, UpdateUserProfileUseCase],
] as const;

const CONTROLLERS = [
  AuthController,
  GoogleAuthController,
  PasswordController,
  ProfileController,
] as const;

async function compile(...extra: NonNullable<ModuleMetadata["imports"]>): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [ConfigModule.forRoot(aConfig().build()), PrismaModule, IdentityModule, ...extra],
  }).compile();
}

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

  it.each(USE_CASES)("provides %s", async (_name, token, useCase) => {
    const moduleRef = await compile();

    expect(moduleRef.get(token, { strict: false })).toBeInstanceOf(useCase);
    await moduleRef.close();
  });

  it.each(CONTROLLERS.map((controller) => [controller.name, controller] as const))(
    "provides the %s",
    async (_name, controller) => {
      const moduleRef = await compile();

      expect(moduleRef.get(controller, { strict: false })).toBeInstanceOf(controller);
      await moduleRef.close();
    },
  );

  it("provides exactly the four controllers, with no email-verification controller", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", IdentityModule);

    expect(controllers).toEqual([
      AuthController,
      GoogleAuthController,
      PasswordController,
      ProfileController,
    ]);
  });

  it("index.ts exports StartSignUp and CompleteSignUp, not the removed sign-up use cases", () => {
    expect(identityIndex.START_SIGN_UP).toBe(START_SIGN_UP);
    expect(identityIndex.COMPLETE_SIGN_UP).toBe(COMPLETE_SIGN_UP);
    const exported = Object.keys(identityIndex);
    expect(exported).not.toContain("SignUpWithPassword");
    expect(exported).not.toContain("VerifyEmail");
    expect(exported).not.toContain("ResendVerificationEmail");
  });

  it("index.ts exports GetUserProfile's token", () => {
    expect(identityIndex.GET_USER_PROFILE).toBe(GET_USER_PROFILE);
  });

  it("index.ts exports CheckAccountExists and RegisterInvitedUser tokens", () => {
    expect(identityIndex.CHECK_ACCOUNT_EXISTS).toBe(CHECK_ACCOUNT_EXISTS);
    expect(identityIndex.REGISTER_INVITED_USER).toBe(REGISTER_INVITED_USER);
  });

  it("index.ts exports no use case class", () => {
    const exported = Object.keys(identityIndex);
    for (const [, , useCase] of USE_CASES) {
      expect(exported).not.toContain(useCase.name);
    }
  });

  it("exports AuthenticateAccessToken to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHENTICATE, { strict: false })).toBeInstanceOf(
      AuthenticateAccessTokenUseCase,
    );
    await moduleRef.close();
  });

  it("exports CheckAccountExists and RegisterInvitedUser to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_CHECK_ACCOUNT_EXISTS, { strict: false })).toBeInstanceOf(
      CheckAccountExistsUseCase,
    );
    expect(moduleRef.get(EXPORTED_REGISTER_INVITED_USER, { strict: false })).toBeInstanceOf(
      RegisterInvitedUserUseCase,
    );
    await moduleRef.close();
  });

  it("rejects a garbage access token with VF_UNAUTHENTICATED", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authenticate = moduleRef.get<IAuthenticateAccessToken>(EXPORTED_AUTHENTICATE, {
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
    const start = moduleRef.get<IStartGoogleSignIn>(START_GOOGLE_SIGN_IN, { strict: false });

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
