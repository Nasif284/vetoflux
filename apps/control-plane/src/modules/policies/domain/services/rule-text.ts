import { ErrorRules, type ErrorRule } from "@vetoflux/errors";

// Security: with invisible or bidi characters a reviewer would see another rule than the one run.
const UNSAFE = /[\p{Cc}\p{Cs}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
const LINE_BREAKS_AND_TABS = /[\n\r\t]/g;

/** The rule that a one-line text breaks, or null. */
export function lineProblem(raw: string, maxCodePoints: number): ErrorRule | null {
  return lengthProblem(raw, maxCodePoints) ?? characterProblem(raw);
}

/** Like `lineProblem`, but line breaks and tabs are allowed. */
export function blockProblem(raw: string, maxCodePoints: number): ErrorRule | null {
  return lengthProblem(raw, maxCodePoints) ?? blockCharacterProblem(raw);
}

export function blockCharacterProblem(raw: string): ErrorRule | null {
  return characterProblem(raw.replace(LINE_BREAKS_AND_TABS, ""));
}

function characterProblem(raw: string): ErrorRule | null {
  return UNSAFE.test(raw) ? ErrorRules.NO_CONTROL_CHARACTERS : null;
}

function lengthProblem(raw: string, maxCodePoints: number): ErrorRule | null {
  const isBlank = raw.trim() === "";
  return isBlank || Array.from(raw).length > maxCodePoints ? ErrorRules.LENGTH : null;
}
