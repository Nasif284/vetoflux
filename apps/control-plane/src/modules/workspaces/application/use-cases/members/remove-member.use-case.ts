import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { OwnershipRules } from "../../../domain/services/ownership-rules.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface RemoveMemberInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** The target membership's UUID, without `mem_`, as taken from the path. */
  membershipId: string;
  ip: string | null;
}

function notFound(): DomainError {
  return new DomainError("VF_NOT_FOUND", "Member not found.");
}

// A malformed path id is reported as not found, like any other unknown id (spec §8).
function checkedMembershipId(raw: string): MembershipId {
  try {
    return MembershipId.create(raw);
  } catch {
    throw notFound();
  }
}

// Access ends on the removed member's next request: roles are looked up per request and never
// cached or put in the access token.
export class RemoveMember {
  readonly #transaction: WorkspacesTransaction;
  readonly #clock: Clock;
  readonly #rules = new OwnershipRules();

  constructor(deps: { transaction: WorkspacesTransaction; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: RemoveMemberInput): Promise<void> {
    // Checked before any I/O.
    const membershipId = checkedMembershipId(input.membershipId);
    const { workspaceId, userId } = input;

    await this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // Security: the workspace row lock is taken before owners are counted, so two removals
      // at once cannot both pass the last-owner check.
      const workspace = await repositories.workspaces.lockById(workspaceId);
      if (workspace === null) {
        throw notFound();
      }
      // Read again under the lock: the guard's check may be stale if the caller was just
      // removed or demoted.
      const actorRole = await repositories.memberships.findRole(workspaceId.value, userId);
      if (actorRole === null) {
        throw new DomainError("VF_FORBIDDEN", "You are not a member of this workspace.");
      }
      const target = await repositories.memberships.findById(workspaceId, membershipId);
      if (target === null) {
        throw notFound();
      }

      const ownerCount = await repositories.memberships.countOwners(workspaceId);
      this.#rules.checkRemoval({
        actorRole,
        targetRole: target.role,
        ownerCount,
        actorIsTarget: target.userId.equals(userId),
      });

      await repositories.memberships.remove(target);
      const now = this.#clock.now();
      // Security: the event goes to the audit ledger, so it carries ids only, never the role.
      await repositories.configChanges.record({
        workspaceId,
        eventType: "membership.removed",
        entityType: "membership",
        entityId: target.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Member removed.",
        occurredAt: now,
      });

      // Security: an open invite the removed member created would let them back in, for
      // example through an invite to their own second address. Cancelled in this transaction.
      const cancelled = await repositories.invites.removeOpenCreatedBy(workspaceId, target.userId);
      for (const inviteId of cancelled) {
        await repositories.configChanges.record({
          workspaceId,
          eventType: "membership.invite_cancelled",
          entityType: "invite",
          entityId: inviteId.value,
          actorUserId: userId,
          actorIp: input.ip,
          changedFields: [],
          summary: "Invite cancelled because its creator was removed.",
          occurredAt: now,
        });
      }
    });
  }
}
