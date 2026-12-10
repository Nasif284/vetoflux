import { DomainError } from "@vetoflux/errors";

// RFC 9562: version digit 1–8 and variant bits 10xx. The version rule also rules out the nil UUID.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class MembershipId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): MembershipId {
    if (!UUID_PATTERN.test(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Membership ID is not a valid UUID.", {
        details: [{ field: "membership_id", rule: "uuid" }],
      });
    }
    return new MembershipId(raw.toLowerCase());
  }

  equals(other: MembershipId): boolean {
    return this.value === other.value;
  }
}
