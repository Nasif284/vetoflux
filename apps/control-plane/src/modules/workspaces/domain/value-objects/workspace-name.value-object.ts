import { DomainError } from "@vetoflux/errors";

const MAX_CODE_POINTS = 100;

// Any Unicode control character (C0, DEL and C1). The name is put into invite emails, so a line
// break in it could forge extra lines or headers there.
const CONTROL_CHARACTER = /\p{Cc}/u;

// With the `u` flag, `.` matches one whole code point, so an emoji counts once, the same way
// Postgres char_length() counts in the CHECK. `s` lets `.` match every character.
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
