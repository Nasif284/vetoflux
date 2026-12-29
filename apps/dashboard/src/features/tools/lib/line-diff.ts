import { toAsciiTwins } from "./look-alikes.ts";
import { withoutHiddenCharacters } from "./visible-text.ts";

export interface IDiffRow {
  readonly kind: "same" | "removed" | "added";
  readonly text: string;
  /** A changed line on the other side looks the same, so this one shows its characters as codes. */
  readonly showNonAscii: boolean;
}

export interface ILineDiff {
  readonly left: readonly IDiffRow[];
  readonly right: readonly IDiffRow[];
}

const MAX_LINE_PAIRS = 1_000_000;

/** `table[i][j]` is the length of the longest common subsequence from lines `i` and `j` on. */
function commonLengths(before: readonly string[], after: readonly string[]): Uint32Array[] {
  const table = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i -= 1) {
    const row = table[i];
    const nextRow = table[i + 1];
    if (row === undefined || nextRow === undefined) {
      continue;
    }
    for (let j = after.length - 1; j >= 0; j -= 1) {
      row[j] =
        before[i] === after[j]
          ? (nextRow[j + 1] ?? 0) + 1
          : Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  return table;
}

/** Which lines both texts have, as one flag per line. */
function markCommon(before: readonly string[], after: readonly string[]) {
  const inBefore = before.map(() => false);
  const inAfter = after.map(() => false);
  // Above the limit nothing is marked: then the whole old and the whole new text are shown.
  if (before.length * after.length <= MAX_LINE_PAIRS) {
    const table = commonLengths(before, after);
    let i = 0;
    let j = 0;
    while (i < before.length && j < after.length) {
      if (before[i] === after[j]) {
        inBefore[i] = true;
        inAfter[j] = true;
        i += 1;
        j += 1;
      } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
        i += 1;
      } else {
        j += 1;
      }
    }
  }
  return { inBefore, inAfter };
}

function countCommonStart(before: readonly string[], after: readonly string[]): number {
  let count = 0;
  while (count < before.length && count < after.length && before[count] === after[count]) {
    count += 1;
  }
  return count;
}

/** What a line looks like: a composed and a decomposed é, for example, look the same. */
function appearance(line: string): string {
  return toAsciiTwins(withoutHiddenCharacters(line).normalize("NFKC"));
}

function changedLooks(lines: readonly string[], isCommon: readonly boolean[]): Set<string> {
  return new Set(lines.filter((_, index) => isCommon[index] !== true).map(appearance));
}

function sameRow(text: string): IDiffRow {
  return { kind: "same", text, showNonAscii: false };
}

export function diffLines(before: readonly string[], after: readonly string[]): ILineDiff {
  const start = countCommonStart(before, after);
  const restBefore = before.slice(start);
  const restAfter = after.slice(start);
  const end = countCommonStart([...restBefore].reverse(), [...restAfter].reverse());
  const middleBefore = restBefore.slice(0, restBefore.length - end);
  const middleAfter = restAfter.slice(0, restAfter.length - end);
  const { inBefore, inAfter } = markCommon(middleBefore, middleAfter);
  const removedLooks = changedLooks(middleBefore, inBefore);
  const addedLooks = changedLooks(middleAfter, inAfter);

  function toRows(
    middle: readonly string[],
    isCommon: readonly boolean[],
    kind: "removed" | "added",
    otherLooks: ReadonlySet<string>,
  ): IDiffRow[] {
    return [
      ...before.slice(0, start).map(sameRow),
      ...middle.map((text, index): IDiffRow =>
        isCommon[index] === true
          ? sameRow(text)
          : { kind, text, showNonAscii: otherLooks.has(appearance(text)) },
      ),
      ...before.slice(before.length - end).map(sameRow),
    ];
  }

  return {
    left: toRows(middleBefore, inBefore, "removed", addedLooks),
    right: toRows(middleAfter, inAfter, "added", removedLooks),
  };
}
