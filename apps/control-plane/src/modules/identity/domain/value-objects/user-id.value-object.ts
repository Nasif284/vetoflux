import { DomainError } from "@vetoflux/errors";

// RFC 9562: version digit 1–8 and variant bits 10xx. The version rule also rules out the nil UUID.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class UserId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): UserId {
    if (!UUID_PATTERN.test(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "User ID is not a valid UUID.", {
        details: [{ field: "user_id", rule: "uuid" }],
      });
    }
    return new UserId(raw.toLowerCase());
  }

  equals(other: UserId): boolean {
    return this.value === other.value;
  }
}
