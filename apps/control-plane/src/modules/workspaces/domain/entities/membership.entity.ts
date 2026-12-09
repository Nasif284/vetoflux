import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MembershipId } from "../value-objects/membership-id.value-object.ts";
import { Role } from "../value-objects/role.value-object.ts";
import type { WorkspaceId } from "../value-objects/workspace-id.value-object.ts";
import type { Invite } from "./invite.entity.ts";

interface MembershipState {
  id: MembershipId;
  workspaceId: WorkspaceId;
  userId: UserId;
  role: Role;
  invitedBy: UserId | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface GrantOwnerInput {
  id: MembershipId;
  workspaceId: WorkspaceId;
  userId: UserId;
  now: Date;
}

export interface FromInviteInput {
  id: MembershipId;
  invite: Invite;
  userId: UserId;
  now: Date;
}

/** Every stored field, for loading a membership back from storage. */
export type RestoreMembershipInput = MembershipState;

// Dates are mutable objects, so they are copied on the way in and out to keep the state private.
function copyDate(date: Date): Date {
  return new Date(date.getTime());
}

export class Membership {
  readonly #state: MembershipState;

  private constructor(state: MembershipState) {
    this.#state = state;
  }

  // Only for the user who creates a workspace. Every other membership comes from an invite.
  static grantOwner(input: GrantOwnerInput): Membership {
    return new Membership({
      id: input.id,
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: Role.create("owner"),
      invitedBy: null,
      createdAt: copyDate(input.now),
      updatedAt: copyDate(input.now),
      version: 1,
    });
  }

  // Role, workspace and inviter all come from the invite, never from the request, so a caller
  // cannot pick their own role.
  static fromInvite(input: FromInviteInput): Membership {
    const { invite } = input;
    const acceptedBy = invite.acceptedBy;
    // Security: only an invite this same user has just accepted can become a membership.
    if (acceptedBy === null || !acceptedBy.equals(input.userId)) {
      throw new DomainError(
        "VF_INTERNAL",
        "A membership can only come from an invite accepted by the same user.",
      );
    }
    return new Membership({
      id: input.id,
      workspaceId: invite.workspaceId,
      userId: input.userId,
      role: invite.role.toRole(),
      invitedBy: invite.createdBy,
      createdAt: copyDate(input.now),
      updatedAt: copyDate(input.now),
      version: 1,
    });
  }

  // Loads a stored membership as it is: rules apply when it was created or changed, not when read.
  static restore(input: RestoreMembershipInput): Membership {
    return new Membership({
      ...input,
      createdAt: copyDate(input.createdAt),
      updatedAt: copyDate(input.updatedAt),
    });
  }

  get id(): MembershipId {
    return this.#state.id;
  }

  get workspaceId(): WorkspaceId {
    return this.#state.workspaceId;
  }

  get userId(): UserId {
    return this.#state.userId;
  }

  get role(): Role {
    return this.#state.role;
  }

  get invitedBy(): UserId | null {
    return this.#state.invitedBy;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  get updatedAt(): Date {
    return copyDate(this.#state.updatedAt);
  }

  get version(): number {
    return this.#state.version;
  }

  // Who may make this change (and the last-owner rule) is checked by OwnershipRules before this
  // is called. The version is not bumped here: the repository checks it and bumps it on save.
  changeRole(role: Role, now: Date): void {
    this.#state.role = role;
    this.#state.updatedAt = copyDate(now);
  }
}
