import { Module, type DynamicModule, type Provider, type Type } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { RandomOpaqueTokenFactory } from "../../shared/infrastructure/crypto/random-opaque-token-factory.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import {
  PRISMA_CLIENT,
  TRANSACTION_SCOPE,
} from "../../shared/infrastructure/prisma/prisma.module.ts";
import { PrismaRateLimiter } from "../../shared/infrastructure/prisma/prisma-rate-limiter.ts";
import type { PrismaTransactionScope } from "../../shared/infrastructure/prisma/transaction-scope.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import {
  CHECK_ACCOUNT_EXISTS,
  type ICheckAccountExists,
  GET_USER_PROFILE,
  type IGetUserProfile,
  REGISTER_INVITED_USER,
  type IRegisterInvitedUser,
} from "../identity/index.ts";
import type { IMembershipRepository } from "./application/ports/repositories/membership.repository.port.ts";
import type { IAccountDirectory } from "./application/ports/services/account-directory.port.ts";
import type { IClock } from "./application/ports/services/clock.port.ts";
import type { IIdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { IInvitedAccounts } from "./application/ports/services/invited-accounts.port.ts";
import type { IOpaqueTokenFactory } from "./application/ports/services/opaque-token-factory.port.ts";
import type {
  IRateLimiter,
  IRateLimitSetting,
} from "./application/ports/services/rate-limiter.port.ts";
import type { IUserDirectory } from "./application/ports/services/user-directory.port.ts";
import type { IWorkspacesTransaction } from "./application/ports/services/workspaces-transaction.port.ts";
import { AuthorizeWorkspaceActionUseCase } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import {
  AUTHORIZE_WORKSPACE_ACTION,
  type IAuthorizeWorkspaceAction,
} from "./application/ports/use-cases/authorize-workspace-action.use-case.port.ts";
import { AcceptInviteUseCase } from "./application/use-cases/invites/accept-invite.use-case.ts";
import {
  ACCEPT_INVITE,
  type IAcceptInvite,
} from "./application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import { CancelInviteUseCase } from "./application/use-cases/invites/cancel-invite.use-case.ts";
import {
  CANCEL_INVITE,
  type ICancelInvite,
} from "./application/ports/use-cases/invites/cancel-invite.use-case.port.ts";
import { CreateInviteUseCase } from "./application/use-cases/invites/create-invite.use-case.ts";
import {
  CREATE_INVITE,
  type ICreateInvite,
} from "./application/ports/use-cases/invites/create-invite.use-case.port.ts";
import { ListInvitesUseCase } from "./application/use-cases/invites/list-invites.use-case.ts";
import {
  LIST_INVITES,
  type IListInvites,
} from "./application/ports/use-cases/invites/list-invites.use-case.port.ts";
import { PreviewInviteUseCase } from "./application/use-cases/invites/preview-invite.use-case.ts";
import {
  PREVIEW_INVITE,
  type IPreviewInvite,
} from "./application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import { RedeemInviteUseCase } from "./application/use-cases/invites/redeem-invite.use-case.ts";
import {
  REDEEM_INVITE,
  type IRedeemInvite,
} from "./application/ports/use-cases/invites/redeem-invite.use-case.port.ts";
import { SignUpWithInviteUseCase } from "./application/use-cases/invites/sign-up-with-invite.use-case.ts";
import {
  SIGN_UP_WITH_INVITE,
  type ISignUpWithInvite,
} from "./application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import { ChangeMemberRoleUseCase } from "./application/use-cases/members/change-member-role.use-case.ts";
import {
  CHANGE_MEMBER_ROLE,
  type IChangeMemberRole,
} from "./application/ports/use-cases/members/change-member-role.use-case.port.ts";
import { ListMembersUseCase } from "./application/use-cases/members/list-members.use-case.ts";
import {
  LIST_MEMBERS,
  type IListMembers,
} from "./application/ports/use-cases/members/list-members.use-case.port.ts";
import { RemoveMemberUseCase } from "./application/use-cases/members/remove-member.use-case.ts";
import {
  REMOVE_MEMBER,
  type IRemoveMember,
} from "./application/ports/use-cases/members/remove-member.use-case.port.ts";
import { AcceptMyInviteUseCase } from "./application/use-cases/my-invites/accept-my-invite.use-case.ts";
import {
  ACCEPT_MY_INVITE,
  type IAcceptMyInvite,
} from "./application/ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";
import { ListMyInvitesUseCase } from "./application/use-cases/my-invites/list-my-invites.use-case.ts";
import {
  LIST_MY_INVITES,
  type IListMyInvites,
} from "./application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { CreateWorkspaceUseCase } from "./application/use-cases/workspaces/create-workspace.use-case.ts";
import {
  CREATE_WORKSPACE,
  type ICreateWorkspace,
} from "./application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import { GetCurrentUserUseCase } from "./application/use-cases/workspaces/get-current-user.use-case.ts";
import {
  GET_CURRENT_USER,
  type IGetCurrentUser,
} from "./application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { GetWorkspaceUseCase } from "./application/use-cases/workspaces/get-workspace.use-case.ts";
import {
  GET_WORKSPACE,
  type IGetWorkspace,
} from "./application/ports/use-cases/workspaces/get-workspace.use-case.port.ts";
import { ListMyWorkspacesUseCase } from "./application/use-cases/workspaces/list-my-workspaces.use-case.ts";
import {
  LIST_MY_WORKSPACES,
  type IListMyWorkspaces,
} from "./application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import { RolePermissions } from "./domain/services/role-permissions.ts";
import { IdentityAccountDirectory } from "./infrastructure/services/identity/identity-account-directory.ts";
import { IdentityInvitedAccounts } from "./infrastructure/services/identity/identity-invited-accounts.ts";
import { IdentityUserDirectory } from "./infrastructure/services/identity/identity-user-directory.ts";
import { MembershipsOnlyTransaction } from "./infrastructure/services/overrides/memberships-only-transaction.ts";
import { PrismaWorkspacesTransaction } from "./infrastructure/repositories/prisma/prisma-workspaces-transaction.ts";
import { InviteAcceptanceController } from "./interface/http/controllers/invite-acceptance.controller.ts";
import { InvitePreviewController } from "./interface/http/controllers/invite-preview.controller.ts";
import {
  INVITE_SIGN_UP_HTTP_OPTIONS,
  InviteSignUpController,
  type IInviteSignUpHttpOptions,
} from "./interface/http/controllers/invite-sign-up.controller.ts";
import { InvitesController } from "./interface/http/controllers/invites.controller.ts";
import { MeController } from "./interface/http/controllers/me.controller.ts";
import { MembersController } from "./interface/http/controllers/members.controller.ts";
import { MyInvitesController } from "./interface/http/controllers/my-invites.controller.ts";
import { WorkspacesController } from "./interface/http/controllers/workspaces.controller.ts";
import { MembershipWorkspaceAuthorizer } from "./interface/http/guards/membership-workspace-authorizer.ts";

export interface IWorkspacesModuleOptions {
  identity: Type | DynamicModule;
  memberships?: IMembershipRepository;
}

const INVITE_PATH = "/invite";
const INVITE_LIMIT_PER_HOUR = 20;
const WORKSPACES_PER_USER = 10;
const INVITE_PREVIEW_PER_IP: IRateLimitSetting = { limit: 30, windowSeconds: 10 * 60 };
const INVITE_SIGN_UP_PER_IP: IRateLimitSetting = { limit: 20, windowSeconds: 60 * 60 };
const INVITE_SIGN_UP_PER_TOKEN: IRateLimitSetting = { limit: 10, windowSeconds: 60 * 60 };

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const OPAQUE_TOKENS = Symbol("OpaqueTokenFactory");
const USER_DIRECTORY = Symbol("UserDirectory");
const ACCOUNT_DIRECTORY = Symbol("AccountDirectory");
const RATE_LIMITER = Symbol("RateLimiter");
const INVITED_ACCOUNTS = Symbol("InvitedAccounts");
const WORKSPACES_TRANSACTION = Symbol("WorkspacesTransaction");
const AUTHORIZER_TRANSACTION = Symbol("AuthorizerTransaction");

@Module({
  controllers: [
    WorkspacesController,
    MembersController,
    InvitesController,
    InviteAcceptanceController,
    MeController,
    MyInvitesController,
    InvitePreviewController,
    InviteSignUpController,
  ],
  providers: [
    { provide: CLOCK, useFactory: (): IClock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IIdGenerator => new UuidV7IdGenerator() },
    {
      provide: OPAQUE_TOKENS,
      useFactory: (): IOpaqueTokenFactory => new RandomOpaqueTokenFactory(),
    },
    {
      provide: USER_DIRECTORY,
      useFactory: (getUserProfile: IGetUserProfile): IUserDirectory =>
        new IdentityUserDirectory({ getUserProfile }),
      inject: [GET_USER_PROFILE],
    },
    {
      provide: ACCOUNT_DIRECTORY,
      useFactory: (checkAccountExists: ICheckAccountExists): IAccountDirectory =>
        new IdentityAccountDirectory({ checkAccountExists }),
      inject: [CHECK_ACCOUNT_EXISTS],
    },
    {
      provide: INVITED_ACCOUNTS,
      useFactory: (registerInvitedUser: IRegisterInvitedUser): IInvitedAccounts =>
        new IdentityInvitedAccounts({ registerInvitedUser }),
      inject: [REGISTER_INVITED_USER],
    },
    {
      provide: INVITE_SIGN_UP_HTTP_OPTIONS,
      useFactory: (clock: IClock): IInviteSignUpHttpOptions => ({ clock }),
      inject: [CLOCK],
    },
    {
      provide: RATE_LIMITER,
      useFactory: (prisma: PrismaClient, clock: IClock): IRateLimiter =>
        new PrismaRateLimiter(prisma, clock),
      inject: [PRISMA_CLIENT, CLOCK],
    },
    {
      provide: WORKSPACES_TRANSACTION,
      useFactory: (
        prisma: PrismaClient,
        config: ControlPlaneConfig,
        ids: IIdGenerator,
        scope: PrismaTransactionScope,
      ): IWorkspacesTransaction =>
        new PrismaWorkspacesTransaction(
          prisma,
          {
            emailPayloadKey: keyBytes(config, "EMAIL_PAYLOAD_KEY"),
            newId: () => ids.newId(),
          },
          scope,
        ),
      inject: [PRISMA_CLIENT, CONFIG, ID_GENERATOR, TRANSACTION_SCOPE],
    },
    {
      provide: AUTHORIZER_TRANSACTION,
      useFactory: (transaction: IWorkspacesTransaction): IWorkspacesTransaction => transaction,
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: AUTHORIZE_WORKSPACE_ACTION,
      useFactory: (transaction: IWorkspacesTransaction): IAuthorizeWorkspaceAction =>
        new AuthorizeWorkspaceActionUseCase({ transaction, permissions: new RolePermissions() }),
      inject: [AUTHORIZER_TRANSACTION],
    },
    {
      provide: MembershipWorkspaceAuthorizer,
      useFactory: (authorize: IAuthorizeWorkspaceAction): MembershipWorkspaceAuthorizer =>
        new MembershipWorkspaceAuthorizer(authorize),
      inject: [AUTHORIZE_WORKSPACE_ACTION],
    },
    {
      provide: CREATE_WORKSPACE,
      useFactory: (
        transaction: IWorkspacesTransaction,
        ids: IIdGenerator,
        clock: IClock,
      ): ICreateWorkspace =>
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
      useFactory: (transaction: IWorkspacesTransaction): IListMyWorkspaces =>
        new ListMyWorkspacesUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: GET_WORKSPACE,
      useFactory: (transaction: IWorkspacesTransaction): IGetWorkspace =>
        new GetWorkspaceUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: GET_CURRENT_USER,
      useFactory: (users: IUserDirectory, transaction: IWorkspacesTransaction): IGetCurrentUser =>
        new GetCurrentUserUseCase({ users, transaction }),
      inject: [USER_DIRECTORY, WORKSPACES_TRANSACTION],
    },
    {
      provide: LIST_MEMBERS,
      useFactory: (transaction: IWorkspacesTransaction): IListMembers =>
        new ListMembersUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: CHANGE_MEMBER_ROLE,
      useFactory: (transaction: IWorkspacesTransaction, clock: IClock): IChangeMemberRole =>
        new ChangeMemberRoleUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: REMOVE_MEMBER,
      useFactory: (transaction: IWorkspacesTransaction, clock: IClock): IRemoveMember =>
        new RemoveMemberUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: CREATE_INVITE,
      useFactory: (
        transaction: IWorkspacesTransaction,
        users: IUserDirectory,
        tokens: IOpaqueTokenFactory,
        ids: IIdGenerator,
        clock: IClock,
        config: ControlPlaneConfig,
      ): ICreateInvite =>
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
      useFactory: (transaction: IWorkspacesTransaction, clock: IClock): IListInvites =>
        new ListInvitesUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: CANCEL_INVITE,
      useFactory: (transaction: IWorkspacesTransaction, clock: IClock): ICancelInvite =>
        new CancelInviteUseCase({ transaction, clock }),
      inject: [WORKSPACES_TRANSACTION, CLOCK],
    },
    {
      provide: REDEEM_INVITE,
      useFactory: (ids: IIdGenerator): IRedeemInvite => new RedeemInviteUseCase({ ids }),
      inject: [ID_GENERATOR],
    },
    {
      provide: ACCEPT_INVITE,
      useFactory: (
        transaction: IWorkspacesTransaction,
        users: IUserDirectory,
        tokens: IOpaqueTokenFactory,
        clock: IClock,
        redeemInvite: IRedeemInvite,
      ): IAcceptInvite =>
        new AcceptInviteUseCase({ transaction, users, tokens, clock, redeemInvite }),
      inject: [WORKSPACES_TRANSACTION, USER_DIRECTORY, OPAQUE_TOKENS, CLOCK, REDEEM_INVITE],
    },
    {
      provide: LIST_MY_INVITES,
      useFactory: (transaction: IWorkspacesTransaction): IListMyInvites =>
        new ListMyInvitesUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: ACCEPT_MY_INVITE,
      useFactory: (
        transaction: IWorkspacesTransaction,
        users: IUserDirectory,
        clock: IClock,
        redeemInvite: IRedeemInvite,
      ): IAcceptMyInvite => new AcceptMyInviteUseCase({ transaction, users, clock, redeemInvite }),
      inject: [WORKSPACES_TRANSACTION, USER_DIRECTORY, CLOCK, REDEEM_INVITE],
    },
    {
      provide: PREVIEW_INVITE,
      useFactory: (
        transaction: IWorkspacesTransaction,
        accounts: IAccountDirectory,
        tokens: IOpaqueTokenFactory,
        rateLimiter: IRateLimiter,
        clock: IClock,
      ): IPreviewInvite =>
        new PreviewInviteUseCase({
          transaction,
          accounts,
          tokens,
          rateLimiter,
          clock,
          settings: { previewPerIp: INVITE_PREVIEW_PER_IP },
        }),
      inject: [WORKSPACES_TRANSACTION, ACCOUNT_DIRECTORY, OPAQUE_TOKENS, RATE_LIMITER, CLOCK],
    },
    {
      provide: SIGN_UP_WITH_INVITE,
      useFactory: (
        transaction: IWorkspacesTransaction,
        accounts: IInvitedAccounts,
        tokens: IOpaqueTokenFactory,
        rateLimiter: IRateLimiter,
        clock: IClock,
        redeemInvite: IRedeemInvite,
      ): ISignUpWithInvite =>
        new SignUpWithInviteUseCase({
          transaction,
          accounts,
          tokens,
          rateLimiter,
          clock,
          redeemInvite,
          settings: {
            signUpPerIp: INVITE_SIGN_UP_PER_IP,
            signUpPerToken: INVITE_SIGN_UP_PER_TOKEN,
          },
        }),
      inject: [
        WORKSPACES_TRANSACTION,
        INVITED_ACCOUNTS,
        OPAQUE_TOKENS,
        RATE_LIMITER,
        CLOCK,
        REDEEM_INVITE,
      ],
    },
  ],
  exports: [AUTHORIZE_WORKSPACE_ACTION, MembershipWorkspaceAuthorizer],
})
export class WorkspacesModule {
  static register(options: IWorkspacesModuleOptions): DynamicModule {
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
