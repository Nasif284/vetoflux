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
import { GetUserProfile } from "../identity/index.ts";
import type { MembershipRepository } from "./application/ports/repositories/membership.repository.port.ts";
import type { Clock } from "./application/ports/services/clock.port.ts";
import type { IdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { OpaqueTokenFactory } from "./application/ports/services/opaque-token-factory.port.ts";
import type { UserDirectory } from "./application/ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "./application/ports/services/workspaces-transaction.port.ts";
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
  /**
   * The identity module the app itself imports (`IdentityModule` or its `withOverrides` result).
   * The same object, so Nest builds identity once and its routes are declared once.
   */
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
      inject: [GetUserProfile],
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
      provide: AuthorizeWorkspaceAction,
      useFactory: (transaction: WorkspacesTransaction): AuthorizeWorkspaceAction =>
        new AuthorizeWorkspaceAction({ transaction, permissions: new RolePermissions() }),
      inject: [AUTHORIZER_TRANSACTION],
    },
    {
      provide: MembershipWorkspaceAuthorizer,
      useFactory: (authorize: AuthorizeWorkspaceAction): MembershipWorkspaceAuthorizer =>
        new MembershipWorkspaceAuthorizer(authorize),
      inject: [AuthorizeWorkspaceAction],
    },
    {
      provide: CreateWorkspace,
      useFactory: (
        transaction: WorkspacesTransaction,
        ids: IdGenerator,
        clock: Clock,
      ): CreateWorkspace =>
        new CreateWorkspace({
          transaction,
          ids,
          clock,
          settings: { workspacesPerUser: WORKSPACES_PER_USER },
        }),
      inject: [WORKSPACES_TRANSACTION, ID_GENERATOR, CLOCK],
    },
    {
      provide: ListMyWorkspaces,
      useFactory: (transaction: WorkspacesTransaction): ListMyWorkspaces =>
        new ListMyWorkspaces({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: GetWorkspace,
      useFactory: (transaction: WorkspacesTransaction): GetWorkspace =>
        new GetWorkspace({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: GetCurrentUser,
      useFactory: (users: UserDirectory, transaction: WorkspacesTransaction): GetCurrentUser =>
        new GetCurrentUser({ users, transaction }),
      inject: [USER_DIRECTORY, WORKSPACES_TRANSACTION],
    },
    {
      provide: ListMembers,
      useFactory: (transaction: WorkspacesTransaction): ListMembers =>
        new ListMembers({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: ChangeMemberRole,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): ChangeMemberRole =>
        new ChangeMemberRole({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: RemoveMember,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): RemoveMember =>
        new RemoveMember({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: CreateInvite,
      useFactory: (
        transaction: WorkspacesTransaction,
        users: UserDirectory,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
        config: ControlPlaneConfig,
      ): CreateInvite =>
        new CreateInvite({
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
      provide: ListInvites,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): ListInvites =>
        new ListInvites({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: CancelInvite,
      useFactory: (transaction: WorkspacesTransaction, clock: Clock): CancelInvite =>
        new CancelInvite({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: AcceptInvite,
      useFactory: (
        transaction: WorkspacesTransaction,
        users: UserDirectory,
        tokens: OpaqueTokenFactory,
        ids: IdGenerator,
        clock: Clock,
      ): AcceptInvite => new AcceptInvite({ transaction, users, tokens, ids, clock }),
      inject: [WORKSPACES_TRANSACTION, USER_DIRECTORY, OPAQUE_TOKENS, ID_GENERATOR, CLOCK],
    },
  ],
  exports: [AuthorizeWorkspaceAction, MembershipWorkspaceAuthorizer],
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
