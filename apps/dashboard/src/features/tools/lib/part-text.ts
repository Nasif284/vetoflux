import type { IDefinitionPart } from "./definition-parts.ts";
import { findLookAlikes } from "./look-alikes.ts";
import { FOLDED_HEAD_LINES, markEmptyRuns, toLines } from "./text-lines.ts";
import { countHiddenCharacters, type ITextSegment, toVisibleLine } from "./visible-text.ts";

export function emptyRunLabel(emptyLines: number): string {
  return `⟨${String(emptyLines)} empty lines⟩`;
}

/** A part as few segments as possible: neighbouring plain text is joined. */
export function partSegments(
  text: string,
  part: IDefinitionPart,
  isFolded: boolean,
): ITextSegment[] {
  const lines = toLines(text);
  const shown = isFolded ? [...lines.slice(0, FOLDED_HEAD_LINES), "…"] : lines;
  const joined: ITextSegment[] = [];

  function add(segment: ITextSegment): void {
    const last = joined.at(-1);
    if (last?.kind === "text" && segment.kind === "text") {
      joined[joined.length - 1] = { kind: "text", text: last.text + segment.text };
    } else {
      joined.push(segment);
    }
  }

  markEmptyRuns(shown.map((line) => ({ text: line }))).forEach((row, index) => {
    if (index > 0) {
      add({ kind: "text", text: "\n" });
    }
    if (row.emptyLines !== undefined) {
      add({ kind: "code", text: emptyRunLabel(row.emptyLines) });
    } else {
      toVisibleLine(row.text, { format: part.format }).forEach(add);
    }
  });
  return joined;
}

function countIn(parts: readonly IDefinitionPart[], count: (text: string) => number): number {
  return parts.reduce((total, { field, text }) => total + count(field) + count(text ?? ""), 0);
}

export function countHiddenIn(parts: readonly IDefinitionPart[]): number {
  return countIn(parts, countHiddenCharacters);
}

export function countLookAlikesIn(parts: readonly IDefinitionPart[]): number {
  return countIn(parts, (text) => findLookAlikes(text).length);
}
