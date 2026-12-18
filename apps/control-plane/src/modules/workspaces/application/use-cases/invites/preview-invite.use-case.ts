import { PlainTextName } from "../../../../../shared/domain/value-objects/plain-text-name.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ClientAddress } from "../../../domain/value-objects/client-address.value-object.ts";
import type { AccountDirectory } from "../../ports/services/account-directory.port.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { OpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { RateLimiter, RateLimitSetting } from "../../ports/services/rate-limiter.port.ts";
import type { UserDirectory } from "../../ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  PreviewInvite,
  PreviewInviteInput,
  PreviewInviteResult,
} from "../../ports/use-cases/invites/preview-invite.use-case.port.ts";

const MAX_TOKEN_LENGTH = 43;

export class PreviewInviteUseCase implements PreviewInvite {
  readonly #transaction: WorkspacesTransaction;
  readonly #users: UserDirectory;
  readonly #accounts: AccountDirectory;
  readonly #tokens: OpaqueTokenFactory;
  readonly #rateLimiter: RateLimiter;
  readonly #clock: Clock;
  readonly #previewPerIp: RateLimitSetting;

  constructor(deps: {
    transaction: WorkspacesTransaction;
    users: UserDirectory;
    accounts: AccountDirectory;
    tokens: OpaqueTokenFactory;
    rateLimiter: RateLimiter;
    clock: Clock;
    settings: { previewPerIp: RateLimitSetting };
  }) {
    this.#transaction = deps.transaction;
    this.#users = deps.users;
    this.#accounts = deps.accounts;
    this.#tokens = deps.tokens;
    this.#rateLimiter = deps.rateLimiter;
    this.#clock = deps.clock;
    this.#previewPerIp = deps.settings.previewPerIp;
  }

  async execute(input: PreviewInviteInput): Promise<PreviewInviteResult> {
    // Security: counted before anything else, so token guessing is limited per address.
    const { allowed } = await this.#rateLimiter.hit({
      scope: RateLimitScopes.INVITE_PREVIEW_BY_IP,
      subject: ClientAddress.create(input.ip).value,
      ...this.#previewPerIp,
    });
    if (!allowed) {
      throw WorkspacesErrors.tooManyInviteAttempts();
    }
    if (input.token.length === 0 || input.token.length > MAX_TOKEN_LENGTH) {
      throw WorkspacesErrors.inviteLinkInvalid();
    }
    const tokenHash = this.#tokens.hashOf(input.token);

    const { invite, workspaceName } = await this.#transaction.asInviteTokenHolder(
      tokenHash,
      async (repositories): Promise<{ invite: Invite; workspaceName: string }> => {
        const found = await repositories.invites.findByHash(tokenHash);
        if (found === null) {
          throw WorkspacesErrors.inviteLinkInvalid();
        }
        found.assertUsableAt(this.#clock.now());
        const workspace = await repositories.workspaces.findById(found.workspaceId);
        if (workspace === null || !workspace.isActive()) {
          throw WorkspacesErrors.inviteLinkInvalid();
        }
        return { invite: found, workspaceName: workspace.name.value };
      },
    );

    const inviter = await this.#users.profileOf(invite.createdBy);
    const accountExists = await this.#accounts.exists(invite.email);
    return {
      workspaceName: PlainTextName.clean(workspaceName),
      inviterDisplayName: inviter === null ? null : PlainTextName.clean(inviter.displayName),
      email: invite.email.value,
      role: invite.role.value,
      expiresAt: invite.expiresAt,
      accountExists,
    };
  }
}
