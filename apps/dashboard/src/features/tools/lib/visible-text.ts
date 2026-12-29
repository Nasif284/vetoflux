import { findLookAlikes } from "./look-alikes.ts";

export type TextFormat = "text" | "json";

export interface ITextSegment {
  /** `code` stands for something a person would not see. */
  readonly kind: "text" | "code";
  readonly text: string;
}

export interface IVisibleOptions {
  readonly format: TextFormat;
  /** Also shows every character outside ASCII as a code. */
  readonly showNonAscii?: boolean;
}

// Security: control, format and unassigned characters, odd spaces, and marks that strike out text.
const HIDDEN =
  /(?![\n\t ])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Z}\p{Me}\p{Default_Ignorable_Code_Point}\u2800\ufffc\u{13441}\u{13442}\u{1d159}]|[\u0334-\u0338]|\u{16fe4}|[\u20d2-\u20d3]|[\u20e5-\u20e6]|[\u20ea-\u20eb]|(?<=\p{M}\p{M})\p{M}/gu;
const HIDDEN_OR_NON_ASCII = /(?![\n\t ])(?:\p{Cc}|\P{ASCII})/gu;
const LONG_BLANK_RUN = /[ \t]{21,}/g;
const NOT_PRINTABLE_ASCII = /[^\n\t\x20-\x7e]/g;

function characterCode(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  return `⟨U+${code.toString(16).toUpperCase().padStart(4, "0")}⟩`;
}

interface ICodedMatch {
  readonly index: number;
  readonly length: number;
  readonly code: string;
}

/** `matches` in the order of the text; the text between them stays as it is. */
function splitAt(text: string, matches: readonly ICodedMatch[]): ITextSegment[] {
  const segments: ITextSegment[] = [];
  let end = 0;
  for (const { index, length, code } of matches) {
    if (index > end) {
      segments.push({ kind: "text", text: text.slice(end, index) });
    }
    segments.push({ kind: "code", text: code });
    end = index + length;
  }
  if (end < text.length) {
    segments.push({ kind: "text", text: text.slice(end) });
  }
  return segments;
}

function codedCharacters(text: string, hidden: RegExp): ICodedMatch[] {
  const found = new Map(findLookAlikes(text).map(({ index, character }) => [index, character]));
  for (const { 0: character, index } of text.matchAll(hidden)) {
    found.set(index, character);
  }
  return [...found]
    .sort(([left], [right]) => left - right)
    .map(([index, character]) => ({
      index,
      length: character.length,
      code: characterCode(character),
    }));
}

function longBlankRuns(text: string): ICodedMatch[] {
  return [...text.matchAll(LONG_BLANK_RUN)].map(({ 0: run, index }) => ({
    index,
    length: run.length,
    code: `⟨${String(run.length)} spaces⟩`,
  }));
}

/** One line, with everything a person would not see or would misread turned into a code. */
export function toVisibleLine(line: string, options: IVisibleOptions): ITextSegment[] {
  // In printed JSON the spaces at the start of a line are our own indentation.
  const indent = options.format === "json" ? (/^ */.exec(line)?.[0] ?? "") : "";
  const hidden = options.showNonAscii === true ? HIDDEN_OR_NON_ASCII : HIDDEN;
  const text = line.slice(indent.length);
  const segments = splitAt(text, codedCharacters(text, hidden)).flatMap((segment) =>
    segment.kind === "code" ? [segment] : splitAt(segment.text, longBlankRuns(segment.text)),
  );
  return indent === "" ? segments : [{ kind: "text", text: indent }, ...segments];
}

/** The same for text without markup, such as the name of a field. */
export function toVisibleString(text: string): string {
  return toVisibleLine(text, { format: "text" })
    .map((segment) => segment.text)
    .join("");
}

/** Security: a name that the server chose is short and read quickly, so only ASCII stays as it is. */
export function toVisibleName(name: string): string {
  return toVisibleLine(name, { format: "text", showNonAscii: true })
    .map((segment) => segment.text)
    .join("");
}

export function countHiddenCharacters(text: string): number {
  return text.match(HIDDEN)?.length ?? 0;
}

export function withoutHiddenCharacters(text: string): string {
  return text.replace(HIDDEN, "");
}

/** For the clipboard: pure ASCII, so nothing hidden is pasted somewhere else. */
export function escapeForCopy(text: string): string {
  return text.replace(
    NOT_PRINTABLE_ASCII,
    (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
