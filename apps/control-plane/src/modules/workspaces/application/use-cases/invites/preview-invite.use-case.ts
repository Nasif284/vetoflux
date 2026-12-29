import type { Invite } from "../../../domain/entities/invite.entity.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ClientAddress } from "../../../../../shared/domain/value-objects/client-address.value-object.ts";
import type { IAccountDirectory } from "../../ports/services/account-directory.port.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IOpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { IRateLimiter, IRateLimitSetting } from "../../ports/services/rate-limiter.port.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  IPreviewInvite,
  IPreviewInviteInput,
  IPreviewInviteResult,
} from "../../ports/use-cases/invites/preview-invite.use-case.port.ts";
import { toInvitePreview } from "../../mappers/invite-preview.mapper.ts";

const MAX_TOKEN_LENGTH = 43;

interface IHeldInvite {
  invite: Invite;
  workspaceName: string;
  inviterName: string | null;
}

export class PreviewInviteUseCase implements IPreviewInvite {
  readonly #transaction: IWorkspacesTransaction;
  readonly #accounts: IAccountDirectory;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #rateLimiter: IRateLimiter;
  readonly #clock: IClock;
  readonly #previewPerIp: IRateLimitSetting;

  constructor(deps: {
    transaction: IWorkspacesTransaction;
    accounts: IAccountDirectory;
    tokens: IOpaqueTokenFactory;
    rateLimiter: IRateLimiter;
    clock: IClock;
    settings: { previewPerIp: IRateLimitSetting };
  }) {
    this.#transaction = deps.transaction;
    this.#accounts = deps.accounts;
    this.#tokens = deps.tokens;
    this.#rateLimiter = deps.rateLimiter;
    this.#clock = deps.clock;
    this.#previewPerIp = deps.settings.previewPerIp;
  }

  async execute(input: IPreviewInviteInput): Promise<IPreviewInviteResult> {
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

    const { invite, workspaceName, inviterName } = await this.#transaction.asInviteTokenHolder(
      tokenHash,
      async (repositories): Promise<IHeldInvite> => {
        const found = await repositories.invites.findByHash(tokenHash);
        if (found === null) {
          throw WorkspacesErrors.inviteLinkInvalid();
        }
        found.assertUsableAt(this.#clock.now());
        const workspace = await repositories.workspaces.findById(found.workspaceId);
        if (workspace === null || !workspace.isActive()) {
          throw WorkspacesErrors.inviteLinkInvalid();
        }
        const inviterName = await repositories.inviters.displayNameOfHeldInvite();
        return { invite: found, workspaceName: workspace.name.value, inviterName };
      },
    );

    const accountExists = await this.#accounts.exists(invite.email);
    return toInvitePreview({ invite, workspaceName, inviterName, accountExists });
  }
}
