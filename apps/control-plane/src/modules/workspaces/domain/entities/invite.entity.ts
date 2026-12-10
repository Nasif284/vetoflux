import { DomainError } from "@vetoflux/errors";
import type { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { InviteId } from "../value-objects/invite-id.value-object.ts";
import type { InviteRole } from "../value-objects/invite-role.value-object.ts";
import type { WorkspaceId } from "../value-objects/workspace-id.value-object.ts";

export const INVITE_LIFETIME_DAYS = 7;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

interface InviteState {
  id: InviteId;
  workspaceId: WorkspaceId;
  email: EmailAddress;
  role: InviteRole;
  // Only the SHA-256 of the token is kept; the token itself is only in the emailed link.
  tokenHash: TokenHash;
  createdBy: UserId;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedBy: UserId | null;
}

export interface IssueInviteInput {
  id: InviteId;
  workspaceId: WorkspaceId;
  email: EmailAddress;
  role: InviteRole;
  tokenHash: TokenHash;
  createdBy: UserId;
  now: Date;
}

/** Every stored field, for loading an invite back from storage. */
export type RestoreInviteInput = InviteState;

export interface AcceptInviteInput {
  userId: UserId;
  userEmail: EmailAddress;
  now: Date;
}

// Dates are mutable objects, so they are copied on the way in and out to keep the state private.
function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class Invite {
  readonly #state: InviteState;

  private constructor(state: InviteState) {
    this.#state = state;
  }

  // The expiry is always computed here, never taken from input, so no caller can issue a
  // longer-lived invite.
  static issue(input: IssueInviteInput): Invite {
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

  // Loads a stored invite as it is: rules apply when it was created or changed, not when read.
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

  // At the exact expiry moment the invite is already expired.
  isExpiredAt(now: Date): boolean {
    return now.getTime() >= this.#state.expiresAt.getTime();
  }

  // Every check runs before anything changes, so a refused accept leaves the invite as it was.
  accept(input: AcceptInviteInput): void {
    if (this.isAccepted()) {
      // Security: a used link answers like an unknown one (Q9), so it reveals nothing more.
      throw new DomainError("VF_TOKEN_INVALID", "This invite link is not valid.");
    }
    if (this.isExpiredAt(input.now)) {
      throw new DomainError("VF_INVITE_EXPIRED", "This invite has expired.");
    }
    if (!this.#state.email.equals(input.userEmail)) {
      // Security: the message never names the invited address, so a forwarded link does not
      // tell the wrong person who was invited. The invite stays open for the right person (Q5).
      throw new DomainError(
        "VF_FORBIDDEN",
        "This invite was sent to a different email address than the one you are signed in with.",
      );
    }
    this.#state.acceptedAt = copyDate(input.now);
    this.#state.acceptedBy = input.userId;
  }

  // An accepted invite has become a membership; that is removed through the members routes.
  assertCancellable(): void {
    if (this.isAccepted()) {
      throw new DomainError("VF_CONFLICT", "This invite has already been accepted.");
    }
  }
}
