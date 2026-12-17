import { WorkspacesErrors } from "../errors/workspaces.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class MembershipId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): MembershipId {
    if (!UUID_PATTERN.test(raw)) {
      throw WorkspacesErrors.membershipIdInvalid();
    }
    return new MembershipId(raw.toLowerCase());
  }

  equals(other: MembershipId): boolean {
    return this.value === other.value;
  }
}
