import { DomainError } from "@vetoflux/errors";

export const ROLES = ["owner", "admin", "approver", "viewer"] as const;

export type RoleName = (typeof ROLES)[number];

// An array lookup, not `raw in someObject`, so names like "__proto__" are never accepted.
function isRoleName(raw: string): raw is RoleName {
  return (ROLES as readonly string[]).includes(raw);
}

export class Role {
  readonly value: RoleName;

  private constructor(value: RoleName) {
    this.value = value;
  }

  static create(raw: string): Role {
    if (!isRoleName(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Unknown role.", {
        details: [{ field: "role", rule: "one_of" }],
      });
    }
    return new Role(raw);
  }

  equals(other: Role): boolean {
    return this.value === other.value;
  }
}
