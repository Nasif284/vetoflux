import { CONTROL_CHARACTER, LONE_SURROGATE, codePointLength, invalidInput } from "./validation-error.ts";

const MIN_LENGTH = 1;
const MAX_LENGTH = 100;

/** The name shown in the dashboard. Any language is fine; control characters are not. */
export class DisplayName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
    Object.freeze(this);
  }

  static create(raw: string): DisplayName {
    const value = raw.trim();

    if (LONE_SURROGATE.test(value)) {
      throw invalidInput("display name contains invalid Unicode");
    }
    const length = codePointLength(value);
    if (length < MIN_LENGTH || length > MAX_LENGTH) {
      throw invalidInput(`display name must be ${String(MIN_LENGTH)}-${String(MAX_LENGTH)} characters`);
    }
    // Control characters (newlines, NUL) could break log lines, emails or the UI.
    if (CONTROL_CHARACTER.test(value)) {
      throw invalidInput("display name must not contain control characters");
    }

    return new DisplayName(value);
  }
}
