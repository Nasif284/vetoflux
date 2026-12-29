import { DomainError } from "@vetoflux/errors";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IOpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { IUserDirectory } from "../../ports/services/user-directory.port.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  IAcceptInvite,
  IAcceptInviteInput,
  IAcceptInviteResult,
} from "../../ports/use-cases/invites/accept-invite.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import type { IRedeemInvite } from "../../ports/use-cases/invites/redeem-invite.use-case.port.ts";

const MAX_TOKEN_LENGTH = 43;

function invalidToken(): DomainError {
  return WorkspacesErrors.inviteLinkInvalid();
}

export class AcceptInviteUseCase implements IAcceptInvite {
  readonly #transaction: IWorkspacesTransaction;
  readonly #users: IUserDirectory;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #redeemInvite: IRedeemInvite;
  readonly #clock: IClock;

  constructor(deps: {
    transaction: IWorkspacesTransaction;
    users: IUserDirectory;
    tokens: IOpaqueTokenFactory;
    clock: IClock;
    redeemInvite: IRedeemInvite;
  }) {
    this.#transaction = deps.transaction;
    this.#users = deps.users;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
    this.#redeemInvite = deps.redeemInvite;
  }

  async execute(input: IAcceptInviteInput): Promise<IAcceptInviteResult> {
    if (input.token.length === 0 || input.token.length > MAX_TOKEN_LENGTH) {
      throw invalidToken();
    }
    const tokenHash = this.#tokens.hashOf(input.token);
    const { userId } = input;

    const profile = await this.#users.profileOf(userId);
    if (profile === null) {
      throw WorkspacesErrors.accountGone();
    }

    return this.#transaction.asInviteToken(userId, tokenHash, async (repositories) => {
      const now = this.#clock.now();

      const invite = await repositories.invites.findByHashForUpdate(tokenHash);
      if (invite === null) {
        throw invalidToken();
      }
      const workspace = await repositories.workspaces.findById(invite.workspaceId);
      if (workspace === null || !workspace.isActive()) {
        throw invalidToken();
      }
      return this.#redeemInvite.execute({
        invite,
        userId,
        userEmail: profile.email,
        ip: input.ip,
        now,
        repositories,
      });
    });
  }
}
