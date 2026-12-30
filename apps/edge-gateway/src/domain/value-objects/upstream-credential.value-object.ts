import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";
import { containsText } from "../services/text-search.ts";

// A shorter one alone would be found in ordinary text and refuse good answers.
const MIN_SEARCHED_ALONE = 8;
// Security: a long repetitive text to look for makes one search block every request for seconds.
const MAX_SEARCHED = 64;
// Passwords that APIs document for a key sent as the username.
const PLACEHOLDER_PASSWORDS: ReadonlySet<string> = new Set([
  "api_token",
  "password",
  "placeholder",
  "x-oauth-basic",
]);
const REDACTED = "[redacted]";
const INSPECT_CUSTOM = Symbol.for("nodejs.util.inspect.custom");
// Security: a line break or NUL could add a header of its own.
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const CONTROL_CHARACTER = /[\x00-\x1f\x7f]/;

/** An opened upstream credential. It prints as [redacted] everywhere. */
export class UpstreamCredential {
  readonly #headerName: string;
  readonly #headerValue: string;
  /** The ends of all forms that must never come back in an answer. */
  readonly #searched: readonly string[];

  private constructor(headerName: string, headerValue: string, secrets: readonly string[]) {
    this.#headerName = headerName;
    this.#headerValue = headerValue;
    const forms = secrets.flatMap((secret) => [secret, ...base64FormsOf(secret)]);
    this.#searched = [...new Set(forms.map((form) => form.slice(-MAX_SEARCHED)))];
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
    // Some APIs take their key as the username, with a short or meaningless password.
    const isKeyTheUsername =
      password.length < MIN_SEARCHED_ALONE || PLACEHOLDER_PASSWORDS.has(password.toLowerCase());
    const alone = isKeyTheUsername ? username : password;
    const secrets = alone.length < MIN_SEARCHED_ALONE ? [pair] : [pair, alone];
    const header = `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
    return new UpstreamCredential("authorization", header, secrets);
  }

  /** The one header to send upstream, with its lower-case name. */
  revealHeader(): Readonly<Record<string, string>> {
    return { [this.#headerName]: this.#headerValue };
  }

  /** True when any key or string inside a parsed JSON value contains the end of the credential. */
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

// Without padding, because the padded form contains the unpadded one.
function base64FormsOf(text: string): readonly string[] {
  const urlSafe = Buffer.from(text, "utf8").toString("base64url");
  return [urlSafe, urlSafe.replaceAll("-", "+").replaceAll("_", "/")];
}

// Security: the error names no value, because the value is the secret.
function checked(value: string): string {
  if (value === "" || CONTROL_CHARACTER.test(value)) {
    throw EdgeGatewayErrors.gatewayUnavailable();
  }
  return value;
}
