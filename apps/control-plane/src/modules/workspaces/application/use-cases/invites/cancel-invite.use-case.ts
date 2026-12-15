import { DomainError } from "@vetoflux/errors";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  CancelInvite,
  CancelInviteInput,
} from "../../ports/use-cases/invites/cancel-invite.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";

function notFound(): DomainError {
  return WorkspacesErrors.inviteNotFound();
}

// A malformed path id is reported as not found, like any other unknown id (spec §8).
function checkedInviteId(raw: string): InviteId {
  try {
    return InviteId.create(raw);
  } catch {
    throw notFound();
  }
}

export class CancelInviteUseCase implements CancelInvite {
  readonly #transaction: WorkspacesTransaction;
  readonly #clock: Clock;

  constructor(deps: { transaction: WorkspacesTransaction; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: CancelInviteInput): Promise<void> {
    // Checked before any I/O.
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
      // Security: the event goes to the audit ledger, so it carries ids only, never the email.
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
