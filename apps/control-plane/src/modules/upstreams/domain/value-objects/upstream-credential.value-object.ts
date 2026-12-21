import { ErrorRules } from "@vetoflux/errors";
import { SecretText } from "../../../../shared/domain/value-objects/secret-text.value-object.ts";
import { AuthTypes, type AuthType } from "../enums/auth-type.enum.ts";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const REDACTED = "[redacted]";
const SECRET_MAX_LENGTH = 4096;
const USERNAME_MAX_LENGTH = 256;
const HINT_MIN_LENGTH = 16;
const HINT_LENGTH = 4;
// Security: S1 puts the value in an HTTP header, so printable ASCII only (no CR/LF injection).
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

const SECRET_FIELD = "credential.secret";
const USERNAME_FIELD = "credential.username";
const PASSWORD_FIELD = "credential.password";

function checkValue(value: string, field: string, maxLength: number): SecretText {
  if (value.length < 1 || value.length > maxLength) {
    throw UpstreamsErrors.credentialInvalid(field, ErrorRules.LENGTH);
  }
  if (!PRINTABLE_ASCII.test(value)) {
    throw UpstreamsErrors.credentialInvalid(field, ErrorRules.PRINTABLE_ASCII);
  }
  if (value.trim() !== value) {
    throw UpstreamsErrors.credentialInvalid(field, ErrorRules.NOT_ALLOWED);
  }
  return SecretText.of(value);
}

/** A credential for one upstream; every value is a SecretText, so it never prints. */
export class UpstreamCredential {
  readonly #authType: AuthType;
  readonly #secret: SecretText | null;
  readonly #username: SecretText | null;
  readonly #password: SecretText | null;

  private constructor(
    authType: AuthType,
    secret: SecretText | null,
    username: SecretText | null,
    password: SecretText | null,
  ) {
    this.#authType = authType;
    this.#secret = secret;
    this.#username = username;
    this.#password = password;
  }

  static bearer(secret: string): UpstreamCredential {
    return new UpstreamCredential(
      AuthTypes.BEARER,
      checkValue(secret, SECRET_FIELD, SECRET_MAX_LENGTH),
      null,
      null,
    );
  }

  static header(secret: string): UpstreamCredential {
    return new UpstreamCredential(
      AuthTypes.CUSTOM_HEADER,
      checkValue(secret, SECRET_FIELD, SECRET_MAX_LENGTH),
      null,
      null,
    );
  }

  static basic(username: string, password: string): UpstreamCredential {
    const checkedUsername = checkValue(username, USERNAME_FIELD, USERNAME_MAX_LENGTH);
    // Basic auth joins the two with a colon, so a colon in the username would be ambiguous.
    if (username.includes(":")) {
      throw UpstreamsErrors.credentialInvalid(USERNAME_FIELD, ErrorRules.NOT_ALLOWED);
    }
    return new UpstreamCredential(
      AuthTypes.BASIC,
      null,
      checkedUsername,
      checkValue(password, PASSWORD_FIELD, SECRET_MAX_LENGTH),
    );
  }

  get authType(): AuthType {
    return this.#authType;
  }

  get secret(): SecretText | null {
    return this.#secret;
  }

  get username(): SecretText | null {
    return this.#username;
  }

  get password(): SecretText | null {
    return this.#password;
  }

  /** The last 4 characters of the secret or password when it has at least 16, else "". */
  hint(): string {
    const value = (this.#secret ?? this.#password)?.reveal() ?? "";
    // Security: on a short value, 4 characters would give away too much of it.
    return value.length >= HINT_MIN_LENGTH ? value.slice(-HINT_LENGTH) : "";
  }

  /** The UTF-8 JSON the sealer encrypts: {"secret"} or {"username","password"}. */
  toPlaintext(): SecretText {
    const body =
      this.#secret === null
        ? { username: this.#username?.reveal() ?? "", password: this.#password?.reveal() ?? "" }
        : { secret: this.#secret.reveal() };
    return SecretText.of(JSON.stringify(body));
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }
}
