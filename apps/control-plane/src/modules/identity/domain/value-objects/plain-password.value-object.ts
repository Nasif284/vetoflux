import { IdentityErrors } from "../errors/identity.errors.ts";

export const PLAIN_PASSWORD_MIN_LENGTH = 12;
// Security: an upper bound so a huge password cannot burn CPU in Argon2.
export const PLAIN_PASSWORD_MAX_LENGTH = 128;

const REDACTED = "[redacted]";

export class PlainPassword {
  // A private # field, so util.inspect and object spreading cannot see it.
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
  }

  // Not trimmed: spaces are part of a password. Length counts code points, not UTF-16 units.
  static create(raw: string): PlainPassword {
    const length = Array.from(raw).length;
    if (length < PLAIN_PASSWORD_MIN_LENGTH || length > PLAIN_PASSWORD_MAX_LENGTH) {
      throw IdentityErrors.passwordLength(PLAIN_PASSWORD_MIN_LENGTH, PLAIN_PASSWORD_MAX_LENGTH);
    }
    return new PlainPassword(raw);
  }

  reveal(): string {
    return this.#value;
  }

  // Security: a log line, template string or JSON.stringify shows only "[redacted]".
  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }
}
