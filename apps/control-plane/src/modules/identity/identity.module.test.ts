import { Module, type DynamicModule, type ModuleMetadata } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { InMemoryMembershipRepository } from "../../../test/fakes/identity/repositories/in-memory-membership.repository.ts";
import { FakeGoogleIdentity } from "../../../test/fakes/identity/services/fake-google-identity.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { AuthenticateAccessToken } from "./application/use-cases/authenticate-access-token.use-case.ts";
import { AuthorizeWorkspaceAction } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import { CompleteSignUp } from "./application/use-cases/complete-sign-up.use-case.ts";
import { CompleteGoogleSignIn } from "./application/use-cases/complete-google-sign-in.use-case.ts";
import { IssueSession } from "./application/use-cases/issue-session.use-case.ts";
import { RefreshSession } from "./application/use-cases/refresh-session.use-case.ts";
import { SignInWithPassword } from "./application/use-cases/sign-in-with-password.use-case.ts";
import { SignOut } from "./application/use-cases/sign-out.use-case.ts";
import { StartGoogleSignIn } from "./application/use-cases/start-google-sign-in.use-case.ts";
import { StartSignUp } from "./application/use-cases/start-sign-up.use-case.ts";
import { IdentityModule } from "./identity.module.ts";
import * as identityIndex from "./index.ts";
import { IdentityRequestAuthenticator } from "./interface/http/guards/identity-request-authenticator.ts";
import { IdentityWorkspaceAuthorizer } from "./interface/http/guards/identity-workspace-authorizer.ts";
import { UserId } from "../../shared/domain/value-objects/user-id.value-object.ts";
import { AuthController } from "./interface/http/controllers/auth.controller.ts";
import { GoogleAuthController } from "./interface/http/controllers/google-auth.controller.ts";

const EXPORTED_AUTHENTICATE = Symbol("ExportedAuthenticate");
const EXPORTED_AUTHORIZE = Symbol("ExportedAuthorize");
const EXPORTED_AUTHENTICATOR_ADAPTER = Symbol("ExportedAuthenticatorAdapter");
const EXPORTED_AUTHORIZER_ADAPTER = Symbol("ExportedAuthorizerAdapter");
const USER = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";

@Module({})
class OverrideConsumerModule {}

/** A module that imports the given identity module and re-reads the adapters it exports. */
function consumerOf(identity: DynamicModule): DynamicModule {
  return {
    module: OverrideConsumerModule,
    imports: [identity],
    providers: [
      {
        provide: EXPORTED_AUTHORIZER_ADAPTER,
        useFactory: (adapter: IdentityWorkspaceAuthorizer) => adapter,
        inject: [IdentityWorkspaceAuthorizer],
      },
    ],
  };
}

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
    {
      provide: EXPORTED_AUTHENTICATOR_ADAPTER,
      useFactory: (adapter: IdentityRequestAuthenticator) => adapter,
      inject: [IdentityRequestAuthenticator],
    },
    {
      provide: EXPORTED_AUTHORIZER_ADAPTER,
      useFactory: (adapter: IdentityWorkspaceAuthorizer) => adapter,
      inject: [IdentityWorkspaceAuthorizer],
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
  AuthorizeWorkspaceAction,
  StartGoogleSignIn,
  CompleteGoogleSignIn,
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

  it("provides the IdentityRequestAuthenticator and IdentityWorkspaceAuthorizer", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(IdentityRequestAuthenticator, { strict: false })).toBeInstanceOf(
      IdentityRequestAuthenticator,
    );
    expect(moduleRef.get(IdentityWorkspaceAuthorizer, { strict: false })).toBeInstanceOf(
      IdentityWorkspaceAuthorizer,
    );
    await moduleRef.close();
  });

  it("exports both guard adapters to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHENTICATOR_ADAPTER, { strict: false })).toBeInstanceOf(
      IdentityRequestAuthenticator,
    );
    expect(moduleRef.get(EXPORTED_AUTHORIZER_ADAPTER, { strict: false })).toBeInstanceOf(
      IdentityWorkspaceAuthorizer,
    );
    await moduleRef.close();
  });

  it("the exported authorizer denies every action when no override is given", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authorizer = moduleRef.get<IdentityWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    for (const action of authorizer.knownActions()) {
      await expect(
        authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action }),
      ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    }
    await moduleRef.close();
  });

  it("withOverrides with neither override is the real module and still denies", async () => {
    const moduleRef = await compileOnly(consumerOf(IdentityModule.withOverrides({})));
    const authorizer = moduleRef.get<IdentityWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "read" }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    await moduleRef.close();
  });

  it("withOverrides({ memberships }) makes the exported authorizer use that repository", async () => {
    const memberships = new InMemoryMembershipRepository();
    memberships.add(WORKSPACE, UserId.create(USER), "admin");
    const moduleRef = await compileOnly(consumerOf(IdentityModule.withOverrides({ memberships })));
    const authorizer = moduleRef.get<IdentityWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "manage_agents" }),
    ).resolves.toBe(true);
    await expect(
      authorizer.authorize({
        userId: USER,
        workspaceId: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8b02",
        action: "manage_agents",
      }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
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
