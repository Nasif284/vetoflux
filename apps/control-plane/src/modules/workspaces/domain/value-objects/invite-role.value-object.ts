import { Role } from "./role.value-object.ts";
import { WorkspacesErrors } from "../errors/workspaces.errors.ts";
import { INVITE_ROLE_VALUES, type InviteRoleName } from "../enums/invite-role.enum.ts";

// An array lookup, not `raw in someObject`, so names like "__proto__" are never accepted.
function isInviteRoleName(raw: string): raw is InviteRoleName {
  return (INVITE_ROLE_VALUES as readonly string[]).includes(raw);
}

export class InviteRole {
  readonly value: InviteRoleName;

  private constructor(value: InviteRoleName) {
    this.value = value;
  }

  static create(raw: string): InviteRole {
    if (!isInviteRoleName(raw)) {
      throw WorkspacesErrors.inviteRoleInvalid();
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
