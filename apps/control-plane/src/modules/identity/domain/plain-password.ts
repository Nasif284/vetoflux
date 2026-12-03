import { LONE_SURROGATE, codePointLength, invalidInput } from "./validation-error.ts";

// 12 from api.md (Sign up); 128 caps the work one sign-in can ask Argon2id to do (spec Q10).
const MIN_LENGTH = 12;
const MAX_LENGTH = 128;

const REDACTED = "[redacted]";

// The well-known symbol Node's util.inspect looks for. Using Symbol.for keeps the domain free
// of a node:util import (depcruise rule domain-is-pure); Node documents the two as the same.
const INSPECT = Symbol.for("nodejs.util.inspect.custom");

/**
 * A password as the user typed it, before hashing. Normalised with NFKC so the same password
 * typed on different keyboards (e.g. "ﬁ" vs "fi") hashes the same (NIST SP 800-63B).
 * Not trimmed: spaces are part of the password.
 *
 * Printing, logging or JSON-encoding it shows "[redacted]". Only `.value` gives the text, so
 * every place that reads the real password is easy to find in review.
 */
export class PlainPassword {
  // A private field (#) is invisible to Object.keys, JSON.stringify and util.inspect.
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
    Object.freeze(this);
  }

  static create(raw: string): PlainPassword {
    // A lone surrogate becomes U+FFFD when encoded as UTF-8 for hashing, so two different
    // passwords would share one hash. Refuse it rather than guess.
    if (LONE_SURROGATE.test(raw)) {
      throw invalidInput("password contains invalid Unicode");
    }

    // Length is checked after normalisation, because the normalised text is what gets hashed.
    const value = raw.normalize("NFKC");
    const length = codePointLength(value);
    if (length < MIN_LENGTH || length > MAX_LENGTH) {
      throw invalidInput(`password must be ${String(MIN_LENGTH)}-${String(MAX_LENGTH)} characters`);
    }

    return new PlainPassword(value);
  }

  get value(): string {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [INSPECT](): string {
    return REDACTED;
  }
}
