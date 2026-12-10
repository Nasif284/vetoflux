import { Module, type DynamicModule, type ModuleMetadata } from "@nestjs/common";
import { ModulesContainer } from "@nestjs/core";
import { Test, type TestingModule } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { FakeGoogleIdentity } from "../../../test/fakes/identity/services/fake-google-identity.ts";
import { InMemoryMembershipRepository } from "../../../test/fakes/workspaces/repositories/in-memory-membership.repository.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { UserId } from "../../shared/domain/value-objects/user-id.value-object.ts";
import { IdentityModule } from "../identity/index.ts";
import { AuthorizeWorkspaceAction } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import { AcceptInvite } from "./application/use-cases/invites/accept-invite.use-case.ts";
import { CancelInvite } from "./application/use-cases/invites/cancel-invite.use-case.ts";
import { CreateInvite } from "./application/use-cases/invites/create-invite.use-case.ts";
import { ListInvites } from "./application/use-cases/invites/list-invites.use-case.ts";
import { ChangeMemberRole } from "./application/use-cases/members/change-member-role.use-case.ts";
import { ListMembers } from "./application/use-cases/members/list-members.use-case.ts";
import { RemoveMember } from "./application/use-cases/members/remove-member.use-case.ts";
import { CreateWorkspace } from "./application/use-cases/workspaces/create-workspace.use-case.ts";
import { GetCurrentUser } from "./application/use-cases/workspaces/get-current-user.use-case.ts";
import { GetWorkspace } from "./application/use-cases/workspaces/get-workspace.use-case.ts";
import { ListMyWorkspaces } from "./application/use-cases/workspaces/list-my-workspaces.use-case.ts";
import { InviteAcceptanceController } from "./interface/http/controllers/invite-acceptance.controller.ts";
import { InvitesController } from "./interface/http/controllers/invites.controller.ts";
import { MeController } from "./interface/http/controllers/me.controller.ts";
import { MembersController } from "./interface/http/controllers/members.controller.ts";
import { WorkspacesController } from "./interface/http/controllers/workspaces.controller.ts";
import { MembershipWorkspaceAuthorizer } from "./interface/http/guards/membership-workspace-authorizer.ts";
import * as workspacesIndex from "./index.ts";
import { WorkspacesModule } from "./workspaces.module.ts";

const EXPORTED_AUTHORIZE = Symbol("ExportedAuthorize");
const EXPORTED_AUTHORIZER_ADAPTER = Symbol("ExportedAuthorizerAdapter");
const USER = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
// One object, so every import of it below is the same module to Nest.
const WORKSPACES = WorkspacesModule.register({ identity: IdentityModule });

@Module({})
class OverrideConsumerModule {}

/** A module that imports the given workspaces module and re-reads the adapter it exports. */
function consumerOf(workspaces: DynamicModule): DynamicModule {
  return {
    module: OverrideConsumerModule,
    imports: [workspaces],
    providers: [
      {
        provide: EXPORTED_AUTHORIZER_ADAPTER,
        useFactory: (adapter: MembershipWorkspaceAuthorizer) => adapter,
        inject: [MembershipWorkspaceAuthorizer],
      },
    ],
  };
}

/** Another module that needs the exported use case and adapter through WorkspacesModule's exports. */
@Module({
  imports: [WORKSPACES],
  providers: [
    {
      provide: EXPORTED_AUTHORIZE,
      useFactory: (useCase: AuthorizeWorkspaceAction) => useCase,
      inject: [AuthorizeWorkspaceAction],
    },
    {
      provide: EXPORTED_AUTHORIZER_ADAPTER,
      useFactory: (adapter: MembershipWorkspaceAuthorizer) => adapter,
      inject: [MembershipWorkspaceAuthorizer],
    },
  ],
})
class ConsumerModule {}

const USE_CASES = [
  CreateWorkspace,
  ListMyWorkspaces,
  GetWorkspace,
  GetCurrentUser,
  ListMembers,
  ChangeMemberRole,
  RemoveMember,
  CreateInvite,
  ListInvites,
  CancelInvite,
  AcceptInvite,
  AuthorizeWorkspaceAction,
] as const;

const CONTROLLERS = [
  WorkspacesController,
  MembersController,
  InvitesController,
  InviteAcceptanceController,
  MeController,
] as const;

// The module imports IdentityModule, which needs CONFIG and PRISMA_CLIENT.
// Prisma connects lazily, so compiling the module needs no database.
const SHARED_IMPORTS = [ConfigModule.forRoot(aConfig().build()), PrismaModule];

async function compile(...extra: NonNullable<ModuleMetadata["imports"]>): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [...SHARED_IMPORTS, WORKSPACES, ...extra],
  }).compile();
}

// Without WORKSPACES next to it, so a lookup cannot find the unmodified providers.
async function compileOnly(
  ...imports: NonNullable<ModuleMetadata["imports"]>
): Promise<TestingModule> {
  return Test.createTestingModule({ imports: [...SHARED_IMPORTS, ...imports] }).compile();
}

describe("WorkspacesModule", () => {
  it("provides AuthorizeWorkspaceAction", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(AuthorizeWorkspaceAction, { strict: false })).toBeInstanceOf(
      AuthorizeWorkspaceAction,
    );
    await moduleRef.close();
  });

  it("index.ts exports the module, AuthorizeWorkspaceAction and the authorizer adapter", () => {
    expect(workspacesIndex.WorkspacesModule).toBe(WorkspacesModule);
    expect(workspacesIndex.AuthorizeWorkspaceAction).toBe(AuthorizeWorkspaceAction);
    expect(workspacesIndex.MembershipWorkspaceAuthorizer).toBe(MembershipWorkspaceAuthorizer);
  });

  it("exports AuthorizeWorkspaceAction to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHORIZE, { strict: false })).toBeInstanceOf(
      AuthorizeWorkspaceAction,
    );
    await moduleRef.close();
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

  it("registers exactly these five controllers", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", WorkspacesModule);

    expect(controllers).toEqual([...CONTROLLERS]);
  });

  it("index.ts exports every use case and the authorizer adapter", () => {
    const exported: Record<string, unknown> = { ...workspacesIndex };
    for (const useCase of USE_CASES) {
      expect(exported[useCase.name]).toBe(useCase);
    }
    expect(workspacesIndex.MembershipWorkspaceAuthorizer).toBe(MembershipWorkspaceAuthorizer);
  });

  // The real authorizer reads memberships through the database; an unknown action is refused
  // before any query, so this needs no database.
  it("the real module's authorizer denies an unknown action without a database", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authorize = moduleRef.get<AuthorizeWorkspaceAction>(EXPORTED_AUTHORIZE, {
      strict: false,
    });

    await expect(
      authorize.execute({ userId: USER, workspaceId: WORKSPACE, action: "delete_everything" }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    await moduleRef.close();
  });

  it("provides the MembershipWorkspaceAuthorizer", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(MembershipWorkspaceAuthorizer, { strict: false })).toBeInstanceOf(
      MembershipWorkspaceAuthorizer,
    );
    await moduleRef.close();
  });

  it("exports the MembershipWorkspaceAuthorizer to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHORIZER_ADAPTER, { strict: false })).toBeInstanceOf(
      MembershipWorkspaceAuthorizer,
    );
    await moduleRef.close();
  });

  it("the exported authorizer denies an unknown action without a database", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authorizer = moduleRef.get<MembershipWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "delete_everything" }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    await moduleRef.close();
  });

  it("register without memberships still compiles and denies an unknown action", async () => {
    const moduleRef = await compileOnly(
      consumerOf(WorkspacesModule.register({ identity: IdentityModule })),
    );
    const authorizer = moduleRef.get<MembershipWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "delete_everything" }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    await moduleRef.close();
  });

  it("register({ memberships }) makes the exported authorizer use that repository", async () => {
    const memberships = new InMemoryMembershipRepository();
    memberships.seedRole(WORKSPACE, UserId.create(USER), "admin");
    const moduleRef = await compileOnly(
      consumerOf(WorkspacesModule.register({ identity: IdentityModule, memberships })),
    );
    const authorizer = moduleRef.get<MembershipWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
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

  it("imports the identity module it is given, so the app builds identity once", async () => {
    // As the app does in e2e tests: identity with a fake Google, imported by the app and by us.
    const identity = IdentityModule.withOverrides({ googleIdentity: new FakeGoogleIdentity() });
    const moduleRef = await compileOnly(identity, WorkspacesModule.register({ identity }));
    const identityModules = [...moduleRef.get(ModulesContainer).values()].filter(
      (module) => module.metatype === IdentityModule,
    );

    expect(identityModules).toHaveLength(1);
    await moduleRef.close();
  });
});
