import { DomainError } from "@vetoflux/errors";

export const DISPLAY_NAME_MAX_LENGTH = 100;
// Security: the name is put into emails, so no control characters (C0, DEL or C1) that could
// break a header or hide text.
const CONTROL_CHARACTER = /\p{Cc}/u;

export class DisplayName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): DisplayName {
    const value = raw.trim();
    // Code points, so an emoji counts as one character, not two UTF-16 units.
    const length = Array.from(value).length;
    if (length < 1 || length > DISPLAY_NAME_MAX_LENGTH || CONTROL_CHARACTER.test(value)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Display name is not valid.", {
        details: [{ field: "display_name", rule: "display_name" }],
      });
    }
    return new DisplayName(value);
  }
}
