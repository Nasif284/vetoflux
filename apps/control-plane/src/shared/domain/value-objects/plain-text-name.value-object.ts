export const PLAIN_TEXT_NAME_MAX_LENGTH = 100;

// Controls, line breaks, every Unicode separator and the bidi marks, overrides and isolates.
const UNSAFE_IN_NAME = /[\p{Cc}\p{Z}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]+/gu;

/** Cleans a name another person chose before it is shown outside the workspace. */
export const PlainTextName = {
  // Security: line breaks or bidi characters in a name could fake lines or reverse text.
  clean(raw: string): string {
    const oneLine = PlainTextName.oneLine(raw);
    // Cut by code points, not UTF-16 units, so an emoji is never split in half.
    return Array.from(oneLine).slice(0, PLAIN_TEXT_NAME_MAX_LENGTH).join("").trimEnd();
  },

  /** Like `clean`, without the length cut: for longer text such as a description. */
  oneLine(raw: string): string {
    return raw.replace(UNSAFE_IN_NAME, " ").trim();
  },

  /** Like `clean`, but null when there is no name or nothing is left of it after cleaning. */
  cleanOrNull(raw: string | null): string | null {
    const cleaned = raw === null ? "" : PlainTextName.clean(raw);
    return cleaned === "" ? null : cleaned;
  },
} as const;
