import { DomainError } from "@vetoflux/errors";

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
      throw new DomainError("VF_VALIDATION_FAILED", "Return path is not a dashboard path.", {
        details: [{ field: "return_to", rule: "return_path" }],
      });
    }
    return new ReturnPath(raw);
  }
}
