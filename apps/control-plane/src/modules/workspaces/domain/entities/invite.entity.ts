import type { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { InviteId } from "../value-objects/invite-id.value-object.ts";
import type { InviteRole } from "../value-objects/invite-role.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspacesErrors } from "../errors/workspaces.errors.ts";

export const INVITE_LIFETIME_DAYS = 7;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

interface IInviteState {
  id: InviteId;
  workspaceId: WorkspaceId;
  email: EmailAddress;
  role: InviteRole;
  tokenHash: TokenHash;
  createdBy: UserId;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedBy: UserId | null;
}

export interface IIssueInviteInput {
  id: InviteId;
  workspaceId: WorkspaceId;
  email: EmailAddress;
  role: InviteRole;
  tokenHash: TokenHash;
  createdBy: UserId;
  now: Date;
}

export type RestoreInviteInput = IInviteState;

export interface IAcceptInviteInput {
  userId: UserId;
  userEmail: EmailAddress;
  now: Date;
}

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class Invite {
  readonly #state: IInviteState;

  private constructor(state: IInviteState) {
    this.#state = state;
  }

  static issue(input: IIssueInviteInput): Invite {
    return new Invite({
      id: input.id,
      workspaceId: input.workspaceId,
      email: input.email,
      role: input.role,
      tokenHash: input.tokenHash,
      createdBy: input.createdBy,
      createdAt: copyDate(input.now),
      expiresAt: new Date(input.now.getTime() + INVITE_LIFETIME_DAYS * MILLISECONDS_PER_DAY),
      acceptedAt: null,
      acceptedBy: null,
    });
  }

  static restore(input: RestoreInviteInput): Invite {
    return new Invite({
      ...input,
      createdAt: copyDate(input.createdAt),
      expiresAt: copyDate(input.expiresAt),
      acceptedAt: copyDate(input.acceptedAt),
    });
  }

  get id(): InviteId {
    return this.#state.id;
  }

  get workspaceId(): WorkspaceId {
    return this.#state.workspaceId;
  }

  get email(): EmailAddress {
    return this.#state.email;
  }

  get role(): InviteRole {
    return this.#state.role;
  }

  get tokenHash(): TokenHash {
    return this.#state.tokenHash;
  }

  get createdBy(): UserId {
    return this.#state.createdBy;
  }

  get createdAt(): Date {
    return copyDate(this.#state.createdAt);
  }

  get expiresAt(): Date {
    return copyDate(this.#state.expiresAt);
  }

  get acceptedAt(): Date | null {
    return copyDate(this.#state.acceptedAt);
  }

  get acceptedBy(): UserId | null {
    return this.#state.acceptedBy;
  }

  isAccepted(): boolean {
    return this.#state.acceptedAt !== null;
  }

  isExpiredAt(now: Date): boolean {
    return now.getTime() >= this.#state.expiresAt.getTime();
  }

  assertUsableAt(now: Date): void {
    if (this.isAccepted()) {
      throw WorkspacesErrors.inviteLinkInvalid();
    }
    if (this.isExpiredAt(now)) {
      throw WorkspacesErrors.inviteExpired();
    }
  }

  accept(input: IAcceptInviteInput): void {
    this.assertUsableAt(input.now);
    if (!this.#state.email.equals(input.userEmail)) {
      throw WorkspacesErrors.inviteForDifferentEmail();
    }
    this.#state.acceptedAt = copyDate(input.now);
    this.#state.acceptedBy = input.userId;
  }

  assertCancellable(): void {
    if (this.isAccepted()) {
      throw WorkspacesErrors.inviteAlreadyAccepted();
    }
  }
}
