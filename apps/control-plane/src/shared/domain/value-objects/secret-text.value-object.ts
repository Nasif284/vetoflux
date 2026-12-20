const REDACTED = "[redacted]";
// The symbol util.inspect looks for; Symbol.for avoids importing node:util into the domain.
const INSPECT_CUSTOM = Symbol.for("nodejs.util.inspect.custom");

/** A secret string that prints as [redacted] everywhere; only reveal() returns the value. */
export class SecretText {
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
    Object.freeze(this);
  }

  static of(value: string): SecretText {
    return new SecretText(value);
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

  [INSPECT_CUSTOM](): string {
    return REDACTED;
  }
}
