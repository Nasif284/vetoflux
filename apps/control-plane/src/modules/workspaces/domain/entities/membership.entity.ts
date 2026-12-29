import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MembershipId } from "../value-objects/membership-id.value-object.ts";
import { Role } from "../value-objects/role.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { Invite } from "./invite.entity.ts";
import { WorkspacesErrors } from "../errors/workspaces.errors.ts";
import { Roles } from "../enums/role.enum.ts";

interface IMembershipState {
  id: MembershipId;
  workspaceId: WorkspaceId;
  userId: UserId;
  role: Role;
  invitedBy: UserId | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface IGrantOwnerInput {
  id: MembershipId;
  workspaceId: WorkspaceId;
  userId: UserId;
  now: Date;
}

export interface IFromInviteInput {
  id: MembershipId;
  invite: Invite;
  userId: UserId;
  now: Date;
}

export type RestoreMembershipInput = IMembershipState;

function copyDate(date: Date): Date {
  return new Date(date.getTime());
}

export class Membership {
  readonly #state: IMembershipState;

  private constructor(state: IMembershipState) {
    this.#state = state;
  }

  static grantOwner(input: IGrantOwnerInput): Membership {
    return new Membership({
      id: input.id,
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: Role.create(Roles.OWNER),
      invitedBy: null,
      createdAt: copyDate(input.now),
      updatedAt: copyDate(input.now),
      version: 1,
    });
  }

  static fromInvite(input: IFromInviteInput): Membership {
    const { invite } = input;
    const acceptedBy = invite.acceptedBy;
    if (acceptedBy === null || !acceptedBy.equals(input.userId)) {
      throw WorkspacesErrors.membershipWithoutAcceptedInvite();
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

  changeRole(role: Role, now: Date): void {
    this.#state.role = role;
    this.#state.updatedAt = copyDate(now);
  }
}
