import { DomainError } from "@vetoflux/errors";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IUserDirectory } from "../../ports/services/user-directory.port.ts";
import type {
  IInviteTokenRepositories,
  IWorkspacesTransaction,
} from "../../ports/services/workspaces-transaction.port.ts";
import type { IRedeemInvite } from "../../ports/use-cases/invites/redeem-invite.use-case.port.ts";
import type {
  IAcceptMyInvite,
  IAcceptMyInviteInput,
  IAcceptMyInviteResult,
} from "../../ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";

function notFound(): DomainError {
  return WorkspacesErrors.inviteNotFound();
}

function checkedInviteId(raw: string): InviteId {
  try {
    return InviteId.create(raw);
  } catch {
    throw notFound();
  }
}

async function alreadyAccepted(
  invite: Invite,
  userId: UserId,
  repositories: IInviteTokenRepositories,
): Promise<IAcceptMyInviteResult> {
  if (invite.acceptedBy?.equals(userId) !== true) {
    throw notFound();
  }
  const membership = await repositories.memberships.findByUser(invite.workspaceId, userId);
  if (membership === null) {
    throw notFound();
  }
  return { workspaceId: invite.workspaceId.value, role: membership.role.value };
}

export class AcceptMyInviteUseCase implements IAcceptMyInvite {
  readonly #transaction: IWorkspacesTransaction;
  readonly #users: IUserDirectory;
  readonly #clock: IClock;
  readonly #redeemInvite: IRedeemInvite;

  constructor(deps: {
    transaction: IWorkspacesTransaction;
    users: IUserDirectory;
    clock: IClock;
    redeemInvite: IRedeemInvite;
  }) {
    this.#transaction = deps.transaction;
    this.#users = deps.users;
    this.#clock = deps.clock;
    this.#redeemInvite = deps.redeemInvite;
  }

  async execute(input: IAcceptMyInviteInput): Promise<IAcceptMyInviteResult> {
    const inviteId = checkedInviteId(input.inviteId);
    const { userId } = input;

    const profile = await this.#users.profileOf(userId);
    if (profile === null) {
      throw WorkspacesErrors.accountGone();
    }

    // Security: the hash is found only for the caller's own email, so another person's id is 404.
    const tokenHash: TokenHash | null = await this.#transaction.asUser(userId, (repositories) =>
      repositories.myInvites.tokenHashFor(inviteId),
    );
    if (tokenHash === null) {
      throw notFound();
    }

    return this.#transaction.asInviteToken(userId, tokenHash, async (repositories) => {
      const now = this.#clock.now();

      const found = await repositories.invites.findByHash(tokenHash);
      if (found === null) {
        throw notFound();
      }
      if (found.isAccepted()) {
        return alreadyAccepted(found, userId, repositories);
      }

      const invite = await repositories.invites.findByHashForUpdate(tokenHash);
      if (invite === null || invite.isAccepted()) {
        const current = await repositories.invites.findByHash(tokenHash);
        if (current === null) {
          throw notFound();
        }
        return alreadyAccepted(current, userId, repositories);
      }

      const workspace = await repositories.workspaces.findById(invite.workspaceId);
      if (workspace === null || !workspace.isActive()) {
        throw notFound();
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
