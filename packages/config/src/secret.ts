import { inspect } from "node:util";

const REDACTED = "[redacted]";

/**
 * Holds a secret value (API key, password, token) so it cannot leak by accident.
 * Logging it, printing it or turning it into JSON shows "[redacted]"; only reveal()
 * returns the real value, which makes every use of the secret easy to find in review.
 */
export class Secret {
  // A private field (#) is invisible to Object.keys, JSON.stringify and util.inspect.
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
    Object.freeze(this);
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

  [inspect.custom](): string {
    return REDACTED;
  }
}
