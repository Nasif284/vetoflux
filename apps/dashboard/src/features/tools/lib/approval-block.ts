import type { IToolVersion } from "../interfaces/tools.interfaces.ts";
import type { IDefinitionChanges } from "./definition-changes.ts";
import type { IDefinitionPart } from "./definition-parts.ts";
import { FOLD_ABOVE_LINES, lineCount } from "./text-lines.ts";

/** One thing that must be read before approving: a changed part, or a part of a full review. */
export interface IRequiredPart {
  readonly field: string;
  readonly sides: readonly (IDefinitionPart | null)[];
}

export function requiredParts(
  parts: readonly IDefinitionPart[],
  changes: IDefinitionChanges | null,
): IRequiredPart[] {
  return changes === null
    ? parts.map((part) => ({ field: part.field, sides: [part] }))
    : changes.changed.map(({ field, before, after }) => ({ field, sides: [before, after] }));
}

export function isLong(sides: readonly (IDefinitionPart | null)[]): boolean {
  return sides.some((side) => lineCount(side) > FOLD_ABOVE_LINES);
}

export interface IApprovalBlockInput {
  readonly current: IToolVersion;
  readonly isReplaced: boolean;
  /** The definition on screen is the one that its version holds. */
  readonly isVersionShown: boolean;
  readonly required: readonly IRequiredPart[];
  readonly changes: IDefinitionChanges | null;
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
}: IApprovalBlockInput): string | null {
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
