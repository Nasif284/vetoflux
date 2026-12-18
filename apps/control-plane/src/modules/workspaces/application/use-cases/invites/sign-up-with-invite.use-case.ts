import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import {
  RateLimitScopes,
  type RateLimitScope,
} from "../../../domain/enums/rate-limit-scope.enum.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ClientAddress } from "../../../domain/value-objects/client-address.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { InvitedAccounts } from "../../ports/services/invited-accounts.port.ts";
import type { OpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { RateLimiter, RateLimitSetting } from "../../ports/services/rate-limiter.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  RedeemInvite,
  RedeemInviteResult,
} from "../../ports/use-cases/invites/redeem-invite.use-case.port.ts";
import type {
  SignUpWithInvite,
  SignUpWithInviteInput,
  SignUpWithInviteResult,
} from "../../ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";

const MAX_TOKEN_LENGTH = 43;

function hexOf(tokenHash: TokenHash): string {
  return Array.from(tokenHash.toBytes(), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export class SignUpWithInviteUseCase implements SignUpWithInvite {
  readonly #transaction: WorkspacesTransaction;
  readonly #accounts: InvitedAccounts;
  readonly #tokens: OpaqueTokenFactory;
  readonly #rateLimiter: RateLimiter;
  readonly #clock: Clock;
  readonly #redeemInvite: RedeemInvite;
  readonly #signUpPerIp: RateLimitSetting;
  readonly #signUpPerToken: RateLimitSetting;

  constructor(deps: {
    transaction: WorkspacesTransaction;
    accounts: InvitedAccounts;
    tokens: OpaqueTokenFactory;
    rateLimiter: RateLimiter;
    clock: Clock;
    redeemInvite: RedeemInvite;
    settings: { signUpPerIp: RateLimitSetting; signUpPerToken: RateLimitSetting };
  }) {
    this.#transaction = deps.transaction;
    this.#accounts = deps.accounts;
    this.#tokens = deps.tokens;
    this.#rateLimiter = deps.rateLimiter;
    this.#clock = deps.clock;
    this.#redeemInvite = deps.redeemInvite;
    this.#signUpPerIp = deps.settings.signUpPerIp;
    this.#signUpPerToken = deps.settings.signUpPerToken;
  }

  async execute(input: SignUpWithInviteInput): Promise<SignUpWithInviteResult> {
    await this.#limit(
      RateLimitScopes.INVITE_SIGN_UP_BY_IP,
      ClientAddress.create(input.ip).value,
      this.#signUpPerIp,
    );
    if (input.token.length === 0 || input.token.length > MAX_TOKEN_LENGTH) {
      throw WorkspacesErrors.inviteLinkInvalid();
    }
    const tokenHash = this.#tokens.hashOf(input.token);
    await this.#limit(
      RateLimitScopes.INVITE_SIGN_UP_BY_TOKEN,
      hexOf(tokenHash),
      this.#signUpPerToken,
    );

    // Security: junk, used and expired tokens are refused here, before any Argon2 work.
    const invite = await this.#usableInvite(tokenHash);

    // Security: the email comes from the invite row, never from the request.
    const account = await this.#accounts.register({
      email: invite.email,
      displayName: input.displayName,
      password: input.password,
      ip: input.ip,
      userAgent: input.userAgent,
      joinWorkspace: (userId) => this.#join(userId, tokenHash, invite, input.ip),
    });
    return {
      user: account.user,
      session: account.session,
      workspaceId: account.joined.workspaceId,
      role: account.joined.role,
    };
  }

  async #limit(scope: RateLimitScope, subject: string, setting: RateLimitSetting): Promise<void> {
    const { allowed } = await this.#rateLimiter.hit({ scope, subject, ...setting });
    if (!allowed) {
      throw WorkspacesErrors.tooManyInviteAttempts();
    }
  }

  #usableInvite(tokenHash: TokenHash): Promise<Invite> {
    return this.#transaction.asInviteTokenHolder(tokenHash, async (repositories) => {
      const invite = await repositories.invites.findByHash(tokenHash);
      if (invite === null) {
        throw WorkspacesErrors.inviteLinkInvalid();
      }
      invite.assertUsableAt(this.#clock.now());
      const workspace = await repositories.workspaces.findById(invite.workspaceId);
      if (workspace === null || !workspace.isActive()) {
        throw WorkspacesErrors.inviteLinkInvalid();
      }
      return invite;
    });
  }

  // Runs inside the new account's transaction: a throw here leaves no account behind.
  #join(
    userId: UserId,
    tokenHash: TokenHash,
    checked: Invite,
    ip: string | null,
  ): Promise<RedeemInviteResult> {
    return this.#transaction.withinInviteSignUp(userId, tokenHash, async (repositories) => {
      const invite = await repositories.invites.findByHashForUpdate(tokenHash);
      if (invite === null) {
        throw WorkspacesErrors.inviteLinkInvalid();
      }
      const workspace = await repositories.workspaces.findById(invite.workspaceId);
      if (workspace === null || !workspace.isActive()) {
        throw WorkspacesErrors.inviteLinkInvalid();
      }
      return this.#redeemInvite.execute({
        invite,
        userId,
        userEmail: checked.email,
        ip,
        now: this.#clock.now(),
        repositories,
      });
    });
  }
}
