import { SharedErrors } from "../errors/shared.errors.ts";

const MIN_LENGTH = 3;
const MAX_LENGTH = 254;
const WHITESPACE_OR_CONTROL = /[\s\p{Cc}]/u;
const ADDRESS_SYNTAX = /[<>()[\],;:"\\]/;

export class EmailAddress {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): EmailAddress {
    const value = raw.trim();
    const parts = value.split("@");
    const isValid =
      value.length >= MIN_LENGTH &&
      value.length <= MAX_LENGTH &&
      parts.length === 2 &&
      parts.every((part) => part.length > 0) &&
      !WHITESPACE_OR_CONTROL.test(value) &&
      !ADDRESS_SYNTAX.test(value);
    if (!isValid) {
      throw SharedErrors.emailInvalid();
    }
    return new EmailAddress(value);
  }

  equals(other: EmailAddress): boolean {
    return this.value.toLowerCase() === other.value.toLowerCase();
  }
}
