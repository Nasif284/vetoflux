import { DomainError } from "@vetoflux/errors";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ICancelInvite,
  ICancelInviteInput,
} from "../../ports/use-cases/invites/cancel-invite.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";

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

export class CancelInviteUseCase implements ICancelInvite {
  readonly #transaction: IWorkspacesTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IWorkspacesTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: ICancelInviteInput): Promise<void> {
    const inviteId = checkedInviteId(input.inviteId);
    const { workspaceId, userId } = input;

    await this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // Security: the row lock makes a cancel wait for an accept, so never both happen.
      const invite = await repositories.invites.findByIdForUpdate(workspaceId, inviteId);
      if (invite === null) {
        throw notFound();
      }
      invite.assertCancellable();

      await repositories.invites.remove(invite);
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.MEMBERSHIP_INVITE_CANCELLED,
        entityType: ConfigChangeEntityTypes.INVITE,
        entityId: invite.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Invite cancelled.",
        occurredAt: this.#clock.now(),
      });
    });
  }
}
