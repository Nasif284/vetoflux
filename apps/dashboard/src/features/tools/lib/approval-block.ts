import type { ToolVersion } from "../interfaces/tools.interfaces.ts";
import type { DefinitionChanges } from "./definition-changes.ts";
import type { DefinitionPart } from "./definition-parts.ts";
import { FOLD_ABOVE_LINES, lineCount } from "./text-lines.ts";

/** One thing that must be read before approving: a changed part, or a part of a full review. */
export interface RequiredPart {
  readonly field: string;
  readonly sides: readonly (DefinitionPart | null)[];
}

export function requiredParts(
  parts: readonly DefinitionPart[],
  changes: DefinitionChanges | null,
): RequiredPart[] {
  return changes === null
    ? parts.map((part) => ({ field: part.field, sides: [part] }))
    : changes.changed.map(({ field, before, after }) => ({ field, sides: [before, after] }));
}

export function isLong(sides: readonly (DefinitionPart | null)[]): boolean {
  return sides.some((side) => lineCount(side) > FOLD_ABOVE_LINES);
}

export interface ApprovalBlockInput {
  readonly current: ToolVersion;
  readonly isReplaced: boolean;
  /** The definition on screen is the one that its version holds. */
  readonly isVersionShown: boolean;
  readonly required: readonly RequiredPart[];
  readonly changes: DefinitionChanges | null;
  readonly isOpen: (field: string) => boolean;
}

/** Security: why Approve is disabled: the reviewer has not seen, or can't see, all of it. */
export function approvalBlock({
  current,
  isReplaced,
  isVersionShown,
  required,
  changes,
  isOpen,
}: ApprovalBlockInput): string | null {
  if (isReplaced) {
    return "This is no longer the current definition.";
  }
  if (current.hasScanFindings) {
    return "Its scan findings can’t be shown.";
  }
  if (
    !isVersionShown ||
    required.some(({ sides }) => sides.some((side) => side !== null && side.text === null))
  ) {
    return "Part of this definition can’t be shown.";
  }
  if (changes?.hasUnseenChange === true) {
    return "The change can’t be shown.";
  }
  if (required.some(({ field, sides }) => isLong(sides) && !isOpen(field))) {
    return "Open every folded part before you approve.";
  }
  return null;
}
