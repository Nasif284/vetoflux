import { IdentityErrors } from "../errors/identity.errors.ts";

export const DISPLAY_NAME_MAX_LENGTH = 100;
const CONTROL_CHARACTER = /\p{Cc}/u;

export class DisplayName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): DisplayName {
    const value = raw.trim();
    const length = Array.from(value).length;
    if (length < 1 || length > DISPLAY_NAME_MAX_LENGTH || CONTROL_CHARACTER.test(value)) {
      throw IdentityErrors.displayNameInvalid();
    }
    return new DisplayName(value);
  }
}
