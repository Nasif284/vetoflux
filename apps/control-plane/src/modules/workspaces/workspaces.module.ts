import {
  SIGN_UP_WITH_INVITE,
  type SignUpWithInvite,
} from "./application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import type { InvitedAccounts } from "./application/ports/services/invited-accounts.port.ts";
import { SignUpWithInviteUseCase } from "./application/use-cases/invites/sign-up-with-invite.use-case.ts";
import { IdentityInvitedAccounts } from "./infrastructure/services/identity/identity-invited-accounts.ts";
import {
  INVITE_SIGN_UP_HTTP_OPTIONS,
  InviteSignUpController,
  type InviteSignUpHttpOptions,
} from "./interface/http/controllers/invite-sign-up.controller.ts";
import {
  PREVIEW_INVITE,
  type PreviewInvite,
} from "./application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import type { AccountDirectory } from "./application/ports/services/account-directory.port.ts";
import type {
  RateLimiter,
  RateLimitSetting,
} from "./application/ports/services/rate-limiter.port.ts";
import { PreviewInviteUseCase } from "./application/use-cases/invites/preview-invite.use-case.ts";
import { IdentityAccountDirectory } from "./infrastructure/services/identity/identity-account-directory.ts";
import { PrismaRateLimiter } from "./infrastructure/services/prisma/prisma-rate-limiter.ts";
import { InvitePreviewController } from "./interface/http/controllers/invite-preview.controller.ts";
import {
  ACCEPT_MY_INVITE,
  type AcceptMyInvite,
} from "./application/ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";
import {
  LIST_MY_INVITES,
  type ListMyInvites,
} from "./application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { AcceptMyInviteUseCase } from "./application/use-cases/my-invites/accept-my-invite.use-case.ts";
import { ListMyInvitesUseCase } from "./application/use-cases/my-invites/list-my-invites.use-case.ts";
import { MyInvitesController } from "./interface/http/controllers/my-invites.controller.ts";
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
import type { PrismaTransactionScope } from "../../shared/infrastructure/prisma/transaction-scope.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import {
  CHECK_ACCOUNT_EXISTS,
  type CheckAccountExists,
  GET_USER_PROFILE,
  type GetUserProfile,
  REGISTER_INVITED_USER,
  type RegisterInvitedUser,
} from "../identity/index.ts";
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
import { RedeemInviteUseCase } from "./application/use-cases/invites/redeem-invite.use-case.ts";
import {
  REDEEM_INVITE,
  type RedeemInvite,
} from "./application/ports/use-cases/invites/redeem-invite.use-case.port.ts";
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
import { IdentityUserDirectory } from "./infrastructure/services/identity/identity-user-directory.ts";
import { MembershipsOnlyTransaction } from "./infrastructure/services/overrides/memberships-only-transaction.ts";
import { PrismaWorkspacesTransaction } from "./infrastructure/repositories/prisma/prisma-workspaces-transaction.ts";
import { InviteAcceptanceController } from "./interface/http/controllers/invite-acceptance.controller.ts";
import { InvitesController } from "./interface/http/controllers/invites.controller.ts";
import { MeController } from "./interface/http/controllers/me.controller.ts";
import { MembersController } from "./interface/http/controllers/members.controller.ts";
import { WorkspacesController } from "./interface/http/controllers/workspaces.controller.ts";
import { MembershipWorkspaceAuthorizer } from "./interface/http/guards/membership-workspace-authorizer.ts";

export interface WorkspacesModuleOptions {
  identity: Type | DynamicModule;
  memberships?: MembershipRepository;
}

const INVITE_PATH = "/invite";
const INVITE_LIMIT_PER_HOUR = 20;
const WORKSPACES_PER_USER = 10;
// See docs/specs/s4-invite-onboarding.md §12 Q4 for these numbers.
const INVITE_PREVIEW_PER_IP: RateLimitSetting = { limit: 30, windowSeconds: 10 * 60 };
const INVITE_SIGN_UP_PER_IP: RateLimitSetting = { limit: 20, windowSeconds: 60 * 60 };
const INVITE_SIGN_UP_PER_TOKEN: RateLimitSetting = { limit: 10, windowSeconds: 60 * 60 };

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
      provide: ACCOUNT_DIRECTORY,
      useFactory: (checkAccountExists: CheckAccountExists): AccountDirectory =>
        new IdentityAccountDirectory({ checkAccountExists }),
      inject: [CHECK_ACCOUNT_EXISTS],
    },
    {
      provide: INVITED_ACCOUNTS,
      useFactory: (registerInvitedUser: RegisterInvitedUser): InvitedAccounts =>
        new IdentityInvitedAccounts({ registerInvitedUser }),
      inject: [REGISTER_INVITED_USER],
    },
    {
      provide: INVITE_SIGN_UP_HTTP_OPTIONS,
      useFactory: (clock: Clock): InviteSignUpHttpOptions => ({ clock }),
      inject: [CLOCK],
    },
    {
      provide: RATE_LIMITER,
      useFactory: (prisma: PrismaClient): RateLimiter => new PrismaRateLimiter(prisma),
      inject: [PRISMA_CLIENT],
    },
    {
      provide: WORKSPACES_TRANSACTION,
      useFactory: (
        prisma: PrismaClient,
        config: ControlPlaneConfig,
        ids: IdGenerator,
        scope: PrismaTransactionScope,
      ): WorkspacesTransaction =>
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
      provide: REDEEM_INVITE,
      useFactory: (ids: IdGenerator): RedeemInvite => new RedeemInviteUseCase({ ids }),
      inject: [ID_GENERATOR],
    },
    {
      provide: ACCEPT_INVITE,
      useFactory: (
        transaction: WorkspacesTransaction,
        users: UserDirectory,
        tokens: OpaqueTokenFactory,
        clock: Clock,
        redeemInvite: RedeemInvite,
      ): AcceptInvite =>
        new AcceptInviteUseCase({ transaction, users, tokens, clock, redeemInvite }),
      inject: [WORKSPACES_TRANSACTION, USER_DIRECTORY, OPAQUE_TOKENS, CLOCK, REDEEM_INVITE],
    },
    {
      provide: LIST_MY_INVITES,
      useFactory: (transaction: WorkspacesTransaction): ListMyInvites =>
        new ListMyInvitesUseCase({ transaction }),
      inject: [WORKSPACES_TRANSACTION],
    },
    {
      provide: ACCEPT_MY_INVITE,
      useFactory: (
        transaction: WorkspacesTransaction,
        users: UserDirectory,
        clock: Clock,
        redeemInvite: RedeemInvite,
      ): AcceptMyInvite => new AcceptMyInviteUseCase({ transaction, users, clock, redeemInvite }),
      inject: [WORKSPACES_TRANSACTION, USER_DIRECTORY, CLOCK, REDEEM_INVITE],
    },
    {
      provide: PREVIEW_INVITE,
      useFactory: (
        transaction: WorkspacesTransaction,
        users: UserDirectory,
        accounts: AccountDirectory,
        tokens: OpaqueTokenFactory,
        rateLimiter: RateLimiter,
        clock: Clock,
      ): PreviewInvite =>
        new PreviewInviteUseCase({
          transaction,
          users,
          accounts,
          tokens,
          rateLimiter,
          clock,
          settings: { previewPerIp: INVITE_PREVIEW_PER_IP },
        }),
      inject: [
        WORKSPACES_TRANSACTION,
        USER_DIRECTORY,
        ACCOUNT_DIRECTORY,
        OPAQUE_TOKENS,
        RATE_LIMITER,
        CLOCK,
      ],
    },
    {
      provide: SIGN_UP_WITH_INVITE,
      useFactory: (
        transaction: WorkspacesTransaction,
        accounts: InvitedAccounts,
        tokens: OpaqueTokenFactory,
        rateLimiter: RateLimiter,
        clock: Clock,
        redeemInvite: RedeemInvite,
      ): SignUpWithInvite =>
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
