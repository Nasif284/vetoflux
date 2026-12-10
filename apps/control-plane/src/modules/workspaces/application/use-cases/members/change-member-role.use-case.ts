import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { OwnershipRules } from "../../../domain/services/ownership-rules.ts";
import { RolePermissions } from "../../../domain/services/role-permissions.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { WorkspaceAction } from "../../../domain/value-objects/workspace-action.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

const MANAGE_MEMBERS = WorkspaceAction.create("manage_members");

export interface ChangeMemberRoleInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** The target membership's UUID, without `mem_`, as taken from the path. */
  membershipId: string;
  role: string;
  /** The version the caller read. */
  version: number;
  ip: string | null;
}

export interface ChangeMemberRoleResult {
  /** The membership's UUID, without `mem_`. */
  membershipId: string;
  /** The member's user UUID, without `usr_`. */
  userId: string;
  role: string;
  version: number;
  joinedAt: Date;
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

function checkedVersion(version: number): number {
  if (!Number.isInteger(version) || version < 1) {
    throw new DomainError("VF_VALIDATION_FAILED", "Version must be a whole number from 1.", {
      details: [{ field: "version", rule: "range" }],
    });
  }
  return version;
}

export class ChangeMemberRole {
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
      // Security: the workspace row lock is taken before owners are counted, so two changes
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
      this.#rules.checkRoleChange({
        actorRole,
        targetCurrentRole: target.role,
        newRole,
        ownerCount,
      });
      if (target.version !== version) {
        throw new DomainError("VF_VERSION_CONFLICT", "The member was changed by someone else.");
      }

      const now = this.#clock.now();
      target.changeRole(newRole, now);
      const newVersion = await repositories.memberships.save(target);
      // Security: the event goes to the audit ledger, so it names the field, never the roles.
      await repositories.configChanges.record({
        workspaceId,
        eventType: "membership.role_changed",
        entityType: "membership",
        entityId: target.id.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: ["role"],
        summary: "Member role changed.",
        occurredAt: now,
      });

      // Security: once the member may no longer manage members, an open invite they created
      // would let them get the old role back (for example through their own second address).
      if (!this.#permissions.allows(newRole, MANAGE_MEMBERS)) {
        const cancelled = await repositories.invites.removeOpenCreatedBy(
          workspaceId,
          target.userId,
        );
        for (const inviteId of cancelled) {
          await repositories.configChanges.record({
            workspaceId,
            eventType: "membership.invite_cancelled",
            entityType: "invite",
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
