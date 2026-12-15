import { IdentityErrors } from "../errors/identity.errors.ts";

const MAX_LENGTH = 2048;
const CONTROL_CHARACTER = /\p{Cc}/u;

export class ReturnPath {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  // Security: open redirect: one leading "/" only; "//" and "\" are refused (browsers read a host).
  static create(raw: string): ReturnPath {
    const isValid =
      raw.length <= MAX_LENGTH &&
      raw.startsWith("/") &&
      !raw.startsWith("//") &&
      !raw.includes("\\") &&
      !CONTROL_CHARACTER.test(raw);
    if (!isValid) {
      throw IdentityErrors.returnPathInvalid();
    }
    return new ReturnPath(raw);
  }
}
