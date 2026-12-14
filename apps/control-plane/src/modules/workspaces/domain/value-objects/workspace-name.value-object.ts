import { DomainError } from "@vetoflux/errors";

const MAX_CODE_POINTS = 100;

// Security: control characters (C0, DEL, C1); the name goes into invite emails.
const CONTROL_CHARACTER = /\p{Cc}/u;

// The `u` flag counts code points like Postgres char_length(); `s` lets `.` match everything.
function countCodePoints(text: string): number {
  return text.match(/./gsu)?.length ?? 0;
}

function rejected(rule: string): DomainError {
  return new DomainError("VF_VALIDATION_FAILED", "Workspace name is not valid.", {
    details: [{ field: "name", rule }],
  });
}

export class WorkspaceName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): WorkspaceName {
    // Checked before trimming, because trim() would silently drop a leading or trailing newline.
    if (CONTROL_CHARACTER.test(raw)) {
      throw rejected("no_control_characters");
    }
    const trimmed = raw.trim();
    const length = countCodePoints(trimmed);
    if (length < 1 || length > MAX_CODE_POINTS) {
      throw rejected("length");
    }
    return new WorkspaceName(trimmed);
  }

  equals(other: WorkspaceName): boolean {
    return this.value === other.value;
  }
}
