import { DomainError } from "@vetoflux/errors";
import { Role } from "./role.value-object.ts";

// "owner" is left out on purpose: a stray invite link must never hand over a workspace.
export const INVITE_ROLES = ["admin", "approver", "viewer"] as const;

export type InviteRoleName = (typeof INVITE_ROLES)[number];

// An array lookup, not `raw in someObject`, so names like "__proto__" are never accepted.
function isInviteRoleName(raw: string): raw is InviteRoleName {
  return (INVITE_ROLES as readonly string[]).includes(raw);
}

export class InviteRole {
  readonly value: InviteRoleName;

  private constructor(value: InviteRoleName) {
    this.value = value;
  }

  static create(raw: string): InviteRole {
    if (!isInviteRoleName(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "An invite can grant admin, approver or viewer.", {
        details: [{ field: "role", rule: "one_of" }],
      });
    }
    return new InviteRole(raw);
  }

  toRole(): Role {
    return Role.create(this.value);
  }

  equals(other: InviteRole): boolean {
    return this.value === other.value;
  }
}
