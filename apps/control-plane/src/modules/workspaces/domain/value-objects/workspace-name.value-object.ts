import { ErrorRules } from "@vetoflux/errors";
import { WorkspacesErrors } from "../errors/workspaces.errors.ts";

const MAX_CODE_POINTS = 100;

// Security: control characters (C0, DEL, C1); the name goes into invite emails.
const CONTROL_CHARACTER = /\p{Cc}/u;

// The `u` flag counts code points like Postgres char_length(); `s` lets `.` match everything.
function countCodePoints(text: string): number {
  return text.match(/./gsu)?.length ?? 0;
}

export class WorkspaceName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): WorkspaceName {
    // Checked before trimming, because trim() would silently drop a leading or trailing newline.
    if (CONTROL_CHARACTER.test(raw)) {
      throw WorkspacesErrors.workspaceNameInvalid(ErrorRules.NO_CONTROL_CHARACTERS);
    }
    const trimmed = raw.trim();
    const length = countCodePoints(trimmed);
    if (length < 1 || length > MAX_CODE_POINTS) {
      throw WorkspacesErrors.workspaceNameInvalid(ErrorRules.LENGTH);
    }
    return new WorkspaceName(trimmed);
  }

  equals(other: WorkspaceName): boolean {
    return this.value === other.value;
  }
}
