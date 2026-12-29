import type { IDefinitionPart } from "./definition-parts.ts";

/** A longer part starts folded, with its first lines and a button for the rest. */
export const FOLD_ABOVE_LINES = 200;
export const FOLDED_HEAD_LINES = 12;
const MAX_EMPTY_LINES = 5;
// Security: not `trim()`, which also takes away odd spaces that must show as codes.
const EMPTY_LINE = /^[ \t]*$/;

export function toLines(text: string): string[] {
  return text.split("\n");
}

export function lineCount(part: IDefinitionPart | null): number {
  return part === null || part.text === null ? 0 : toLines(part.text).length;
}

export interface ITextRow {
  readonly text: string;
  /** Rows of another kind never join: a changed empty line must not hide among the same ones. */
  readonly kind?: string;
}

export type MarkedRow<TRow extends ITextRow> = TRow & {
  /** Set when this one row stands for a run of empty lines. */
  readonly emptyLines?: number;
};

/** Turns more than 5 empty lines in a row into one mark, so no text hides far below. */
export function markEmptyRuns<TRow extends ITextRow>(rows: readonly TRow[]): MarkedRow<TRow>[] {
  const marked: MarkedRow<TRow>[] = [];
  let run: TRow[] = [];

  function endRun(): void {
    const [first] = run;
    if (first !== undefined && run.length > MAX_EMPTY_LINES) {
      marked.push({ ...first, emptyLines: run.length });
    } else {
      marked.push(...run);
    }
    run = [];
  }

  for (const row of rows) {
    const isEmpty = EMPTY_LINE.test(row.text);
    if (!isEmpty || run[0]?.kind !== row.kind) {
      endRun();
    }
    if (isEmpty) {
      run.push(row);
    } else {
      marked.push(row);
    }
  }
  endRun();
  return marked;
}
