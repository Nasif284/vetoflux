import { DomainError } from "@vetoflux/errors";
import { OwnershipRules } from "../../../domain/services/ownership-rules.ts";
import { RolePermissions } from "../../../domain/services/role-permissions.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { WorkspaceAction } from "../../../domain/value-objects/workspace-action.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ChangeMemberRole,
  ChangeMemberRoleInput,
  ChangeMemberRoleResult,
} from "../../ports/use-cases/members/change-member-role.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";
import { WorkspaceActions } from "../../../domain/enums/workspace-action.enum.ts";

const MANAGE_MEMBERS = WorkspaceAction.create(WorkspaceActions.MANAGE_MEMBERS);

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

function checkedVersion(version: number): number {
  if (!Number.isInteger(version) || version < 1) {
    throw WorkspacesErrors.versionOutOfRange();
  }
  return version;
}

export class ChangeMemberRoleUseCase implements ChangeMemberRole {
  readonly #transaction: WorkspacesTransaction;
  readonly #clock: Clock;
  readonly #rules = new OwnershipRules();
  readonly #permissions = new RolePermissions();

  constructor(deps: { transaction: WorkspacesTransaction; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: ChangeMemberRoleInput): Promise<ChangeMemberRoleResult> {
    // Checked before any I/O.
    const newRole = Role.create(input.role);
    const version = checkedVersion(input.version);
    const membershipId = checkedMembershipId(input.membershipId);
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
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
      this.#rules.checkRoleChange({
        actorRole,
        targetCurrentRole: target.role,
        newRole,
        ownerCount,
      });
      if (target.version !== version) {
        throw WorkspacesErrors.memberChanged();
      }

      const now = this.#clock.now();
      target.changeRole(newRole, now);
      const newVersion = await repositories.memberships.save(target);
      // Security: the event goes to the audit ledger, so it names the field, never the roles.
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.MEMBERSHIP_ROLE_CHANGED,
        entityType: ConfigChangeEntityTypes.MEMBERSHIP,
        entityId: target.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: ["role"],
        summary: "Member role changed.",
        occurredAt: now,
      });

      // Security: a member who can no longer manage members loses their open invites too.
      if (!this.#permissions.allows(newRole, MANAGE_MEMBERS)) {
        const cancelled = await repositories.invites.removeOpenCreatedBy(
          workspaceId,
          target.userId,
        );
        for (const inviteId of cancelled) {
          await repositories.configChanges.record({
            workspaceId,
            eventType: ConfigChangeEventTypes.MEMBERSHIP_INVITE_CANCELLED,
            entityType: ConfigChangeEntityTypes.INVITE,
            entityId: inviteId.value,
            actorUserId: userId,
            actorIp: input.ip,
            changedFields: [],
            summary: "Invite cancelled because its creator may no longer manage members.",
            occurredAt: now,
          });
        }
      }

      return {
        membershipId: target.id.value,
        userId: target.userId.value,
        role: target.role.value,
        version: newVersion,
        joinedAt: target.createdAt,
      };
    });
  }
}
