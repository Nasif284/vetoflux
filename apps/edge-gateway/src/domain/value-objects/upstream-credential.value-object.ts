import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const REDACTED = "[redacted]";
const INSPECT_CUSTOM = Symbol.for("nodejs.util.inspect.custom");
// Security: a line break or NUL could add a header of its own.
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const CONTROL_CHARACTER = /[\x00-\x1f\x7f]/;

/** An opened upstream credential. It prints as [redacted] everywhere. */
export class UpstreamCredential {
  readonly #headerName: string;
  readonly #headerValue: string;
  /** The part that must never come back in an answer. */
  readonly #secret: string;

  private constructor(headerName: string, scheme: string, secret: string) {
    this.#headerName = headerName;
    this.#headerValue = scheme + secret;
    this.#secret = secret;
  }

  static bearer(token: string): UpstreamCredential {
    return new UpstreamCredential("authorization", "Bearer ", checked(token));
  }

  static customHeader(name: string, value: string): UpstreamCredential {
    return new UpstreamCredential(name.toLowerCase(), "", checked(value));
  }

  static basic(username: string, password: string): UpstreamCredential {
    // Basic auth joins the two with a colon, so one in the username would move the password.
    if (username.includes(":")) {
      throw EdgeGatewayErrors.gatewayUnavailable();
    }
    const pair = `${checked(username)}:${checked(password)}`;
    return new UpstreamCredential(
      "authorization",
      "Basic ",
      Buffer.from(pair, "utf8").toString("base64"),
    );
  }

  /** The one header to send upstream, with its lower-case name. */
  revealHeader(): Readonly<Record<string, string>> {
    return { [this.#headerName]: this.#headerValue };
  }

  /** True when any key or string inside a parsed JSON value contains the credential. */
  isIn(value: unknown): boolean {
    // A list of open values, not recursion, so deep nesting cannot overflow the stack.
    const open: unknown[] = [value];
    while (open.length > 0) {
      const next = open.pop();
      if (typeof next === "string") {
        if (next.includes(this.#secret)) {
          return true;
        }
      } else if (typeof next === "object" && next !== null) {
        for (const [key, member] of Object.entries(next)) {
          open.push(key, member);
        }
      }
    }
    return false;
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

// Security: the error names no value, because the value is the secret.
function checked(value: string): string {
  if (value === "" || CONTROL_CHARACTER.test(value)) {
    throw EdgeGatewayErrors.gatewayUnavailable();
  }
  return value;
}
