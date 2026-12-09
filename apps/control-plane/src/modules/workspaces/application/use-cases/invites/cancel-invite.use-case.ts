import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface CancelInviteInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** The invite's UUID, without `inv_`, as taken from the path. */
  inviteId: string;
  ip: string | null;
}

function notFound(): DomainError {
  return new DomainError("VF_NOT_FOUND", "Invite not found.");
}

// A malformed path id is reported as not found, like any other unknown id (spec §8).
function checkedInviteId(raw: string): InviteId {
  try {
    return InviteId.create(raw);
  } catch {
    throw notFound();
  }
}

export class CancelInvite {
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
      // Security: the row lock makes a cancel wait for an accept of the same invite, so an
      // invite is never both cancelled and turned into a membership.
      const invite = await repositories.invites.findByIdForUpdate(workspaceId, inviteId);
      if (invite === null) {
        throw notFound();
      }
      invite.assertCancellable();

      await repositories.invites.remove(invite);
      // Security: the event goes to the audit ledger, so it carries ids only, never the email.
      await repositories.configChanges.record({
        workspaceId,
        eventType: "membership.invite_cancelled",
        entityType: "invite",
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
