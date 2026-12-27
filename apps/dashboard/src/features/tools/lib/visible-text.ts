export type TextFormat = "text" | "json";

export interface TextSegment {
  /** `code` stands for something a person would not see. */
  readonly kind: "text" | "code";
  readonly text: string;
}

export interface VisibleOptions {
  readonly format: TextFormat;
  /** Also shows every character outside ASCII as a code. */
  readonly showNonAscii?: boolean;
}

// Security: control, format, bidi and unassigned characters, odd spaces, and blank glyphs.
const HIDDEN =
  /(?![\n\t ])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;
const HIDDEN_OR_NON_ASCII = /(?![\n\t ])(?:\p{Cc}|\P{ASCII})/gu;
const LONG_BLANK_RUN = /[ \t]{21,}/g;
const NOT_PRINTABLE_ASCII = /[^\n\t\x20-\x7e]/g;

function characterCode(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  return `⟨U+${code.toString(16).toUpperCase().padStart(4, "0")}⟩`;
}

function splitBy(text: string, pattern: RegExp, toCode: (match: string) => string): TextSegment[] {
  const segments: TextSegment[] = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > end) {
      segments.push({ kind: "text", text: text.slice(end, match.index) });
    }
    segments.push({ kind: "code", text: toCode(match[0]) });
    end = match.index + match[0].length;
  }
  if (end < text.length) {
    segments.push({ kind: "text", text: text.slice(end) });
  }
  return segments;
}

/** One line, with everything a person would not see turned into a code. */
export function toVisibleLine(line: string, options: VisibleOptions): TextSegment[] {
  // In printed JSON the spaces at the start of a line are our own indentation.
  const indent = options.format === "json" ? (/^ */.exec(line)?.[0] ?? "") : "";
  const hidden = options.showNonAscii === true ? HIDDEN_OR_NON_ASCII : HIDDEN;
  const segments = splitBy(line.slice(indent.length), hidden, characterCode).flatMap((segment) =>
    segment.kind === "code"
      ? [segment]
      : splitBy(segment.text, LONG_BLANK_RUN, (run) => `⟨${String(run.length)} spaces⟩`),
  );
  return indent === "" ? segments : [{ kind: "text", text: indent }, ...segments];
}

/** The same for text without markup, such as the name of a field. */
export function toVisibleString(text: string): string {
  return toVisibleLine(text, { format: "text" })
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
