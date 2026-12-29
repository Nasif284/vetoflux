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
import {
  AUTHORIZE_WORKSPACE_ACTION,
  type IAuthorizeWorkspaceAction,
} from "./application/ports/use-cases/authorize-workspace-action.use-case.port.ts";
import { AuthorizeWorkspaceActionUseCase } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import { ACCEPT_INVITE } from "./application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import { ACCEPT_MY_INVITE } from "./application/ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";
import { LIST_MY_INVITES } from "./application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { AcceptMyInviteUseCase } from "./application/use-cases/my-invites/accept-my-invite.use-case.ts";
import { ListMyInvitesUseCase } from "./application/use-cases/my-invites/list-my-invites.use-case.ts";
import { MyInvitesController } from "./interface/http/controllers/my-invites.controller.ts";
import { PREVIEW_INVITE } from "./application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import { PreviewInviteUseCase } from "./application/use-cases/invites/preview-invite.use-case.ts";
import { InvitePreviewController } from "./interface/http/controllers/invite-preview.controller.ts";
import { SIGN_UP_WITH_INVITE } from "./application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import { SignUpWithInviteUseCase } from "./application/use-cases/invites/sign-up-with-invite.use-case.ts";
import { InviteSignUpController } from "./interface/http/controllers/invite-sign-up.controller.ts";
import { AcceptInviteUseCase } from "./application/use-cases/invites/accept-invite.use-case.ts";
import { CANCEL_INVITE } from "./application/ports/use-cases/invites/cancel-invite.use-case.port.ts";
import { CancelInviteUseCase } from "./application/use-cases/invites/cancel-invite.use-case.ts";
import { CREATE_INVITE } from "./application/ports/use-cases/invites/create-invite.use-case.port.ts";
import { CreateInviteUseCase } from "./application/use-cases/invites/create-invite.use-case.ts";
import { LIST_INVITES } from "./application/ports/use-cases/invites/list-invites.use-case.port.ts";
import { ListInvitesUseCase } from "./application/use-cases/invites/list-invites.use-case.ts";
import { CHANGE_MEMBER_ROLE } from "./application/ports/use-cases/members/change-member-role.use-case.port.ts";
import { ChangeMemberRoleUseCase } from "./application/use-cases/members/change-member-role.use-case.ts";
import { LIST_MEMBERS } from "./application/ports/use-cases/members/list-members.use-case.port.ts";
import { ListMembersUseCase } from "./application/use-cases/members/list-members.use-case.ts";
import { REMOVE_MEMBER } from "./application/ports/use-cases/members/remove-member.use-case.port.ts";
import { RemoveMemberUseCase } from "./application/use-cases/members/remove-member.use-case.ts";
import { CREATE_WORKSPACE } from "./application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import { CreateWorkspaceUseCase } from "./application/use-cases/workspaces/create-workspace.use-case.ts";
import { GET_CURRENT_USER } from "./application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { GetCurrentUserUseCase } from "./application/use-cases/workspaces/get-current-user.use-case.ts";
import { GET_WORKSPACE } from "./application/ports/use-cases/workspaces/get-workspace.use-case.port.ts";
import { GetWorkspaceUseCase } from "./application/use-cases/workspaces/get-workspace.use-case.ts";
import { LIST_MY_WORKSPACES } from "./application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import { ListMyWorkspacesUseCase } from "./application/use-cases/workspaces/list-my-workspaces.use-case.ts";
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
const WORKSPACES = WorkspacesModule.register({ identity: IdentityModule });

@Module({})
class OverrideConsumerModule {}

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

@Module({
  imports: [WORKSPACES],
  providers: [
    {
      provide: EXPORTED_AUTHORIZE,
      useFactory: (useCase: IAuthorizeWorkspaceAction) => useCase,
      inject: [AUTHORIZE_WORKSPACE_ACTION],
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
  ["CreateWorkspace", CREATE_WORKSPACE, CreateWorkspaceUseCase],
  ["ListMyWorkspaces", LIST_MY_WORKSPACES, ListMyWorkspacesUseCase],
  ["GetWorkspace", GET_WORKSPACE, GetWorkspaceUseCase],
  ["GetCurrentUser", GET_CURRENT_USER, GetCurrentUserUseCase],
  ["ListMembers", LIST_MEMBERS, ListMembersUseCase],
  ["ChangeMemberRole", CHANGE_MEMBER_ROLE, ChangeMemberRoleUseCase],
  ["RemoveMember", REMOVE_MEMBER, RemoveMemberUseCase],
  ["CreateInvite", CREATE_INVITE, CreateInviteUseCase],
  ["ListInvites", LIST_INVITES, ListInvitesUseCase],
  ["CancelInvite", CANCEL_INVITE, CancelInviteUseCase],
  ["AcceptInvite", ACCEPT_INVITE, AcceptInviteUseCase],
  ["ListMyInvites", LIST_MY_INVITES, ListMyInvitesUseCase],
  ["AcceptMyInvite", ACCEPT_MY_INVITE, AcceptMyInviteUseCase],
  ["PreviewInvite", PREVIEW_INVITE, PreviewInviteUseCase],
  ["SignUpWithInvite", SIGN_UP_WITH_INVITE, SignUpWithInviteUseCase],
  ["AuthorizeWorkspaceAction", AUTHORIZE_WORKSPACE_ACTION, AuthorizeWorkspaceActionUseCase],
] as const;

const CONTROLLERS = [
  WorkspacesController,
  MembersController,
  InvitesController,
  InviteAcceptanceController,
  MeController,
  MyInvitesController,
  InvitePreviewController,
  InviteSignUpController,
] as const;

const SHARED_IMPORTS = [ConfigModule.forRoot(aConfig().build()), PrismaModule];

async function compile(...extra: NonNullable<ModuleMetadata["imports"]>): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [...SHARED_IMPORTS, WORKSPACES, ...extra],
  }).compile();
}

async function compileOnly(
  ...imports: NonNullable<ModuleMetadata["imports"]>
): Promise<TestingModule> {
  return Test.createTestingModule({ imports: [...SHARED_IMPORTS, ...imports] }).compile();
}

describe("WorkspacesModule", () => {
  it("provides AuthorizeWorkspaceAction", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(AUTHORIZE_WORKSPACE_ACTION, { strict: false })).toBeInstanceOf(
      AuthorizeWorkspaceActionUseCase,
    );
    await moduleRef.close();
  });

  it("index.ts exports the module, AuthorizeWorkspaceAction and the authorizer adapter", () => {
    expect(workspacesIndex.WorkspacesModule).toBe(WorkspacesModule);
    expect(workspacesIndex.AUTHORIZE_WORKSPACE_ACTION).toBe(AUTHORIZE_WORKSPACE_ACTION);
    expect(workspacesIndex.MembershipWorkspaceAuthorizer).toBe(MembershipWorkspaceAuthorizer);
  });

  it("exports AuthorizeWorkspaceAction to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHORIZE, { strict: false })).toBeInstanceOf(
      AuthorizeWorkspaceActionUseCase,
    );
    await moduleRef.close();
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

  it("registers exactly these five controllers", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", WorkspacesModule);

    expect(controllers).toEqual([...CONTROLLERS]);
  });

  it("index.ts exports every use case token, no use case class, and the authorizer adapter", () => {
    const exported: Record<string, unknown> = { ...workspacesIndex };
    for (const [, token, useCase] of USE_CASES) {
      expect(Object.values(exported)).toContain(token);
      expect(exported).not.toHaveProperty(useCase.name);
    }
    expect(workspacesIndex.MembershipWorkspaceAuthorizer).toBe(MembershipWorkspaceAuthorizer);
  });

  it("the real module's authorizer denies an unknown action without a database", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authorize = moduleRef.get<IAuthorizeWorkspaceAction>(EXPORTED_AUTHORIZE, {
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
    const identity = IdentityModule.withOverrides({ googleIdentity: new FakeGoogleIdentity() });
    const moduleRef = await compileOnly(identity, WorkspacesModule.register({ identity }));
    const identityModules = [...moduleRef.get(ModulesContainer).values()].filter(
      (module) => module.metatype === IdentityModule,
    );

    expect(identityModules).toHaveLength(1);
    await moduleRef.close();
  });
});
