import { DomainError } from "@vetoflux/errors";

const MAX_LENGTH = 2048;
const CONTROL_CHARACTER = /\p{Cc}/u;

export class ReturnPath {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  // Security: open-redirect defence. Only a path on our own origin is allowed: it must start
  // with one "/" (so no scheme), and "//" or any "\" is refused because browsers read
  // "//host" and "/\host" as another host.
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
