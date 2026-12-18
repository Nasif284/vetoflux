import { DomainError } from "@vetoflux/errors";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { OpaqueTokenFactory } from "../../ports/services/opaque-token-factory.port.ts";
import type { UserDirectory } from "../../ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  AcceptInvite,
  AcceptInviteInput,
  AcceptInviteResult,
} from "../../ports/use-cases/invites/accept-invite.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import type { RedeemInvite } from "../../ports/use-cases/invites/redeem-invite.use-case.port.ts";

const MAX_TOKEN_LENGTH = 43;

function invalidToken(): DomainError {
  return WorkspacesErrors.inviteLinkInvalid();
}

export class AcceptInviteUseCase implements AcceptInvite {
  readonly #transaction: WorkspacesTransaction;
  readonly #users: UserDirectory;
  readonly #tokens: OpaqueTokenFactory;
  readonly #redeemInvite: RedeemInvite;
  readonly #clock: Clock;

  constructor(deps: {
    transaction: WorkspacesTransaction;
    users: UserDirectory;
    tokens: OpaqueTokenFactory;
    clock: Clock;
    redeemInvite: RedeemInvite;
  }) {
    this.#transaction = deps.transaction;
    this.#users = deps.users;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
    this.#redeemInvite = deps.redeemInvite;
  }

  async execute(input: AcceptInviteInput): Promise<AcceptInviteResult> {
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
