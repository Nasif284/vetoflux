import { IdentityErrors } from "../errors/identity.errors.ts";

export const PLAIN_PASSWORD_MIN_LENGTH = 12;
export const PLAIN_PASSWORD_MAX_LENGTH = 128;

const REDACTED = "[redacted]";

export class PlainPassword {
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
  }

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

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }
}
