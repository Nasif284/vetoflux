import { DomainError } from "@vetoflux/errors";

/**
 * The error every identity value object throws for bad input.
 * The message names the rule that failed and never repeats the input: it may be a password,
 * an email address or an attacker's payload, and error messages end up in logs.
 */
export function invalidInput(rule: string): DomainError {
  return new DomainError("VF_VALIDATION_FAILED", rule);
}

/**
 * Guards a value that comes from our own code or database rather than from the user. A
 * failure is a bug or corrupt data, so it is reported as internal (a 500) and the request
 * stops: fail closed.
 */
export function requireInternal(condition: boolean, message: string): void {
  if (!condition) {
    throw new DomainError("VF_INTERNAL_ERROR", message);
  }
}

/** Counts Unicode code points, so an emoji is one character (UTF-16 `.length` would say two). */
export function codePointLength(text: string): number {
  // Splitting into code points (not grapheme clusters) is intended: NIST SP 800-63B counts each
  // code point as one character, and the developer confirmed this unit for spec Q10.
  // eslint-disable-next-line @typescript-eslint/no-misused-spread
  return [...text].length;
}

/** C0 controls, DEL and C1 controls (Unicode category Cc). */
export const CONTROL_CHARACTER = /\p{Cc}/u;

/**
 * A lone UTF-16 surrogate: half of a pair with no partner, which is not valid Unicode text.
 * With the `u` flag a correct pair is read as one code point, so only lone halves match.
 */
export const LONE_SURROGATE = /\p{Cs}/u;
