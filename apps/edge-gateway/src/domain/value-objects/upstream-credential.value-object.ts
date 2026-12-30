import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";
import { containsText } from "../services/text-search.ts";

// A shorter password alone would be found in ordinary text and refuse good answers.
const MIN_SEARCHED_PASSWORD = 8;
const REDACTED = "[redacted]";
const INSPECT_CUSTOM = Symbol.for("nodejs.util.inspect.custom");
// Security: a line break or NUL could add a header of its own.
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const CONTROL_CHARACTER = /[\x00-\x1f\x7f]/;

/** An opened upstream credential. It prints as [redacted] everywhere. */
export class UpstreamCredential {
  readonly #headerName: string;
  readonly #headerValue: string;
  /** The forms that must never come back in an answer. */
  readonly #searched: readonly string[];

  private constructor(headerName: string, headerValue: string, secrets: readonly string[]) {
    this.#headerName = headerName;
    this.#headerValue = headerValue;
    this.#searched = secrets.flatMap((secret) => [secret, toBase64(secret)]);
  }

  static bearer(token: string): UpstreamCredential {
    return new UpstreamCredential("authorization", `Bearer ${checked(token)}`, [token]);
  }

  static customHeader(name: string, value: string): UpstreamCredential {
    return new UpstreamCredential(name.toLowerCase(), checked(value), [value]);
  }

  static basic(username: string, password: string): UpstreamCredential {
    // Basic auth joins the two with a colon, so one in the username would move the password.
    if (username.includes(":")) {
      throw EdgeGatewayErrors.gatewayUnavailable();
    }
    const pair = `${checked(username)}:${checked(password)}`;
    const secrets = password.length < MIN_SEARCHED_PASSWORD ? [pair] : [pair, password];
    return new UpstreamCredential("authorization", `Basic ${toBase64(pair)}`, secrets);
  }

  /** The one header to send upstream, with its lower-case name. */
  revealHeader(): Readonly<Record<string, string>> {
    return { [this.#headerName]: this.#headerValue };
  }

  /** True when any key or string inside a parsed JSON value contains the credential. */
  isIn(value: unknown): boolean {
    return containsText(value, ...this.#searched);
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

function toBase64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

// Security: the error names no value, because the value is the secret.
function checked(value: string): string {
  if (value === "" || CONTROL_CHARACTER.test(value)) {
    throw EdgeGatewayErrors.gatewayUnavailable();
  }
  return value;
}
