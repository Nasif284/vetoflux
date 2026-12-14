import { Module, type DynamicModule, type Provider, type Type } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { RandomOpaqueTokenFactory } from "../../shared/infrastructure/crypto/random-opaque-token-factory.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import { GET_USER_PROFILE, type GetUserProfile } from "../identity/index.ts";
import type { MembershipRepository } from "./application/ports/repositories/membership.repository.port.ts";
import type { Clock } from "./application/ports/services/clock.port.ts";
import type { IdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { OpaqueTokenFactory } from "./application/ports/services/opaque-token-factory.port.ts";
import type { UserDirectory } from "./application/ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "./application/ports/services/workspaces-transaction.port.ts";
import { AuthorizeWorkspaceActionUseCase } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import {
  AUTHORIZE_WORKSPACE_ACTION,
  type AuthorizeWorkspaceAction,
} from "./application/ports/use-cases/authorize-workspace-action.use-case.port.ts";
import { AcceptInviteUseCase } from "./application/use-cases/invites/accept-invite.use-case.ts";
import {
  ACCEPT_INVITE,
  type AcceptInvite,
} from "./application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import { CancelInviteUseCase } from "./application/use-cases/invites/cancel-invite.use-case.ts";
import {
  CANCEL_INVITE,
  type CancelInvite,
} from "./application/ports/use-cases/invites/cancel-invite.use-case.port.ts";
import { CreateInviteUseCase } from "./application/use-cases/invites/create-invite.use-case.ts";
import {
  CREATE_INVITE,
  type CreateInvite,
} from "./application/ports/use-cases/invites/create-invite.use-case.port.ts";
import { ListInvitesUseCase } from "./application/use-cases/invites/list-invites.use-case.ts";
import {
  LIST_INVITES,
  type ListInvites,
} from "./application/ports/use-cases/invites/list-invites.use-case.port.ts";
import { ChangeMemberRoleUseCase } from "./application/use-cases/members/change-member-role.use-case.ts";
import {
  CHANGE_MEMBER_ROLE,
  type ChangeMemberRole,
} from "./application/ports/use-cases/members/change-member-role.use-case.port.ts";
import { ListMembersUseCase } from "./application/use-cases/members/list-members.use-case.ts";
import {
  LIST_MEMBERS,
  type ListMembers,
} from "./application/ports/use-cases/members/list-members.use-case.port.ts";
import { RemoveMemberUseCase } from "./application/use-cases/members/remove-member.use-case.ts";
import {
  REMOVE_MEMBER,
  type RemoveMember,
} from "./application/ports/use-cases/members/remove-member.use-case.port.ts";
import { CreateWorkspaceUseCase } from "./application/use-cases/workspaces/create-workspace.use-case.ts";
import {
  CREATE_WORKSPACE,
  type CreateWorkspace,
} from "./application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import { GetCurrentUserUseCase } from "./application/use-cases/workspaces/get-current-user.use-case.ts";
import {
  GET_CURRENT_USER,
  type GetCurrentUser,
} from "./application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { GetWorkspaceUseCase } from "./application/use-cases/workspaces/get-workspace.use-case.ts";
import {
  GET_WORKSPACE,
  type GetWorkspace,
} from "./application/ports/use-cases/workspaces/get-workspace.use-case.port.ts";
import { ListMyWorkspacesUseCase } from "./application/use-cases/workspaces/list-my-workspaces.use-case.ts";
import {
  LIST_MY_WORKSPACES,
  type ListMyWorkspaces,
} from "./application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import { RolePermissions } from "./domain/services/role-permissions.ts";
import { IdentityUserDirectory } from "./infrastructure/identity/identity-user-directory.ts";
import { MembershipsOnlyTransaction } from "./infrastructure/overrides/memberships-only-transaction.ts";
import { PrismaWorkspacesTransaction } from "./infrastructure/prisma/prisma-workspaces-transaction.ts";
import { InviteAcceptanceController } from "./interface/http/controllers/invite-acceptance.controller.ts";
import { InvitesController } from "./interface/http/controllers/invites.controller.ts";
import { MeController } from "./interface/http/controllers/me.controller.ts";
import { MembersController } from "./interface/http/controllers/members.controller.ts";
import { WorkspacesController } from "./interface/http/controllers/workspaces.controller.ts";
import { MembershipWorkspaceAuthorizer } from "./interface/http/guards/membership-workspace-authorizer.ts";

export interface WorkspacesModuleOptions {
  /** The identity module the app imports; the same object, so Nest builds it only once. */
  identity: Type | DynamicModule;
  /** Test only: the memberships the authorizer reads roles from. */
  memberships?: MembershipRepository;
}

// The dashboard page invite emails link to (uiux.md P03 reads `#token=`, spec Q7).
const INVITE_PATH = "/invite";
// Security: anti-abuse limits (spec Q11); fixed product rules, so not settings.
const INVITE_LIMIT_PER_HOUR = 20;
const WORKSPACES_PER_USER = 10;

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const OPAQUE_TOKENS = Symbol("OpaqueTokenFactory");
const USER_DIRECTORY = Symbol("UserDirectory");
const WORKSPACES_TRANSACTION = Symbol("WorkspacesTransaction");
// The authorizer's own transaction, so a test can swap only the role lookup behind the guard.
const AUTHORIZER_TRANSACTION = Symbol("AuthorizerTransaction");

// No static imports: register() adds the identity module the app gives it.
@Module({
  controllers: [
    WorkspacesController,
    MembersController,
    InvitesController,
    InviteAcceptanceController,
    MeController,
  ],
  providers: [
    { provide: CLOCK, useFactory: (): Clock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IdGenerator => new UuidV7IdGenerator() },
    {
      provide: OPAQUE_TOKENS,
      useFactory: (): OpaqueTokenFactory => new RandomOpaqueTokenFactory(),
    },
    {
      provide: USER_DIRECTORY,
      useFactory: (getUserProfile: GetUserProfile): UserDirectory =>
        new IdentityUserDirectory({ getUserProfile }),
      inject: [GET_USER_PROFILE],
    },
    {
      provide: WORKSPACES_TRANSACTION,
      useFactory: (
        prisma: PrismaClient,
        config: ControlPlaneConfig,
        ids: IdGenerator,
      ): WorkspacesTransaction =>
        new PrismaWorkspacesTransaction(prisma, {
          emailPayloadKey: keyBytes(config, "EMAIL_PAYLOAD_KEY"),
          newId: () => ids.newId(),
        }),
      inject: [PRISMA_CLIENT, CONFIG, ID_GENERATOR],
    },
    {
      provide: AUTHORIZER_TRANSACTION,
      useFactory: (transaction: WorkspacesTransaction): WorkspacesTransaction => transaction,
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: AUTHORIZE_WORKSPACE_ACTION,
      useFactory: (transaction: WorkspacesTransaction): AuthorizeWorkspaceAction =>
        new AuthorizeWorkspaceActionUseCase({ transaction, permissions: new RolePermissions() }),
      inject: [AUTHORIZER_TRANSACTION],
    },
    {
      provide: MembershipWorkspaceAuthorizer,
      useFactory: (authorize: AuthorizeWorkspaceAction): MembershipWorkspaceAuthorizer =>
        new MembershipWorkspaceAuthorizer(authorize),
      inject: [AUTHORIZE_WORKSPACE_ACTION],
    },
    {
      provide: CREATE_WORKSPACE,
      useFactory: (
        transaction: WorkspacesTransaction,
        ids: IdGenerator,
        clock: Clock,
      ): CreateWorkspace =>
        new CreateWorkspaceUseCase({
          transaction,
          ids,
          clock,
          settings: { workspacesPerUser: WORKSPACES_PER_USER },
        }),
      inject: [WORKSPACES_TRANSACTION, ID_GENERATOR, CLOCK],
    },
    {
      provide: LIST_MY_WORKSPACES,
      useFactory: (transaction: WorkspacesTransaction): ListMyWorkspaces =>
        new ListMyWorkspacesUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: GET_WORKSPACE,
      useFactory: (transaction: WorkspacesTransaction): GetWorkspace =>
        new GetWorkspaceUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: GET_CURRENT_USER,
      useFactory: (users: UserDirectory, transaction: WorkspacesTransaction): GetCurrentUser =>
        new GetCurrentUserUseCase({ users, transaction }),
      inject: [USER_DIRECTORY, WORKSPACES_TRANSACTION],
    },
    {
      provide: LIST_MEMBERS,
      useFactory: (transaction: WorkspacesTransaction): ListMembers =>
        new ListMembersUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: CHANGE_MEMBER_ROLE,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): ChangeMemberRole =>
        new ChangeMemberRoleUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: REMOVE_MEMBER,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): RemoveMember =>
        new RemoveMemberUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: CREATE_INVITE,
      useFactory: (
        transaction: WorkspacesTransaction,
        users: UserDirectory,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
        config: ControlPlaneConfig,
      ): CreateInvite =>
        new CreateInviteUseCase({
          transaction,
          users,
          tokens,
          ids,
          clock,
          settings: {
            dashboardOrigin: config.DASHBOARD_ORIGIN,
            invitePath: INVITE_PATH,
            inviteLimitPerHour: INVITE_LIMIT_PER_HOUR,
          },
        }),
      inject: [WORKSPACES_TRANSACTION, USER_DIRECTORY, OPAQUE_TOKENS, ID_GENERATOR, CLOCK, CONFIG],
    },
    {
      provide: LIST_INVITES,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): ListInvites =>
        new ListInvitesUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: CANCEL_INVITE,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): CancelInvite =>
        new CancelInviteUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: ACCEPT_INVITE,
      useFactory: (
        transaction: WorkspacesTransaction,
        users: UserDirectory,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
      ): AcceptInvite => new AcceptInviteUseCase({ transaction, users, tokens, ids, clock }),
      inject: [WORKSPACES_TRANSACTION, USER_DIRECTORY, OPAQUE_TOKENS, ID_GENERATOR, CLOCK],
    },
  ],
  exports: [AUTHORIZE_WORKSPACE_ACTION, MembershipWorkspaceAuthorizer],
})
export class WorkspacesModule {
  static register(options: WorkspacesModuleOptions): DynamicModule {
    const providers: Provider[] = [];
    if (options.memberships !== undefined) {
      providers.push({
        provide: AUTHORIZER_TRANSACTION,
        useValue: new MembershipsOnlyTransaction(options.memberships),
      });
    }
    return { module: WorkspacesModule, imports: [options.identity], providers };
  }
}
