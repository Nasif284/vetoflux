import { DomainError } from "@vetoflux/errors";
import { OwnershipRules } from "../../../domain/services/ownership-rules.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  RemoveMember,
  RemoveMemberInput,
} from "../../ports/use-cases/members/remove-member.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";

function notFound(): DomainError {
  return WorkspacesErrors.memberNotFound();
}

// A malformed path id is reported as not found, like any other unknown id (spec §8).
function checkedMembershipId(raw: string): MembershipId {
  try {
    return MembershipId.create(raw);
  } catch {
    throw notFound();
  }
}

// Access ends on the next request: roles are read per request, never cached in the token.
export class RemoveMemberUseCase implements RemoveMember {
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
      // Security: lock the workspace before counting owners, so the last-owner check cannot race.
      const workspace = await repositories.workspaces.lockById(workspaceId);
      if (workspace === null) {
        throw notFound();
      }
      // Read again under the lock; the guard's check may be stale.
      const actorRole = await repositories.memberships.findRole(workspaceId.value, userId);
      if (actorRole === null) {
        throw WorkspacesErrors.notAMember();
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
        eventType: ConfigChangeEventTypes.MEMBERSHIP_REMOVED,
        entityType: ConfigChangeEntityTypes.MEMBERSHIP,
        entityId: target.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Member removed.",
        occurredAt: now,
      });

      // Security: the removed member's open invites are cancelled here, so they cannot come back.
      const cancelled = await repositories.invites.removeOpenCreatedBy(workspaceId, target.userId);
      for (const inviteId of cancelled) {
        await repositories.configChanges.record({
          workspaceId,
          eventType: ConfigChangeEventTypes.MEMBERSHIP_INVITE_CANCELLED,
          entityType: ConfigChangeEntityTypes.INVITE,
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
