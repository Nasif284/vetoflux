import { ErrorRules, type ErrorRule } from "@vetoflux/errors";

// Security: with invisible or bidi characters a reviewer would see another rule than the one run.
const UNSAFE =
  /(?!\u200C|\u200D|\uFE0E|\uFE0F)[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
// Security: a hidden character or an odd space in a tool name makes a block rule match nothing.
const UNSAFE_IN_EXPRESSION =
  /(?! )[\p{Cc}\p{Cf}\p{Cs}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/u;
const LINE_BREAKS_AND_TABS = /[\n\r\t]/g;
// A return alone ends a line in some editors but not in S2, which would hide code in a comment.
const EXPRESSION_BREAKS_AND_TABS = /\r\n|[\n\t]/g;

/** The rule that a one-line text breaks, or null. */
export function lineProblem(raw: string, maxCodePoints: number): ErrorRule | null {
  return lengthProblem(raw, maxCodePoints) ?? characterProblem(raw);
}

/** Like `lineProblem`, but line breaks and tabs are allowed. */
export function blockProblem(raw: string, maxCodePoints: number): ErrorRule | null {
  const text = raw.replace(LINE_BREAKS_AND_TABS, "");
  return lengthProblem(raw, maxCodePoints) ?? characterProblem(text);
}

/** Stricter than the others: everything but letters, signs, spaces and line breaks is refused. */
export function expressionCharacterProblem(raw: string): ErrorRule | null {
  const text = raw.replace(EXPRESSION_BREAKS_AND_TABS, "");
  return UNSAFE_IN_EXPRESSION.test(text) ? ErrorRules.NO_CONTROL_CHARACTERS : null;
}

function characterProblem(raw: string): ErrorRule | null {
  return UNSAFE.test(raw) ? ErrorRules.NO_CONTROL_CHARACTERS : null;
}

function lengthProblem(raw: string, maxCodePoints: number): ErrorRule | null {
  const isBlank = raw.trim() === "";
  return isBlank || Array.from(raw).length > maxCodePoints ? ErrorRules.LENGTH : null;
}
