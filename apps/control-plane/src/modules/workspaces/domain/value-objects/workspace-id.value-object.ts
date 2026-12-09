import { DomainError } from "@vetoflux/errors";

// RFC 9562: version digit 1–8 and variant bits 10xx. The version rule also rules out the nil UUID.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class WorkspaceId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): WorkspaceId {
    if (!UUID_PATTERN.test(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Workspace ID is not a valid UUID.", {
        details: [{ field: "workspace_id", rule: "uuid" }],
      });
    }
    return new WorkspaceId(raw.toLowerCase());
  }

  equals(other: WorkspaceId): boolean {
    return this.value === other.value;
  }
}
