import { invalidInput } from "./validation-error.ts";

const MIN_LENGTH = 3;
const MAX_LENGTH = 254;

// Printable ASCII only (0x21–0x7E): this one check rules out spaces, tabs, control characters
// and non-ASCII letters. Internationalised addresses are not accepted for now (spec Q10).
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

/** An email address. Kept as typed (trimmed); compared case-insensitively, like `citext`. */
export class Email {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
    Object.freeze(this);
  }

  static create(raw: string): Email {
    const value = raw.trim();

    if (value.length < MIN_LENGTH || value.length > MAX_LENGTH) {
      throw invalidInput(`email must be ${String(MIN_LENGTH)}-${String(MAX_LENGTH)} characters`);
    }
    if (!PRINTABLE_ASCII.test(value)) {
      throw invalidInput("email may contain only printable ASCII characters and no spaces");
    }

    const parts = value.split("@");
    const [local, domain] = parts;
    if (parts.length !== 2 || !local || !domain) {
      throw invalidInput("email must have exactly one @ with text on both sides");
    }

    return new Email(value);
  }

  equals(other: Email): boolean {
    // Safe to lower-case here: the value is ASCII only, so no locale rules apply.
    return this.value.toLowerCase() === other.value.toLowerCase();
  }
}
