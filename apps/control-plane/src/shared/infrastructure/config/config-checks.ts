const KEY_BYTES = 32;

export const KEY_RULE = "must be standard base64 of exactly 32 bytes";

/** The 32 bytes `raw` encodes, or null when it is not canonical standard base64 of 32 bytes. */
export function decodeKey(raw: string): Uint8Array | null {
  const bytes = Buffer.from(raw, "base64");
  // Security: Node's base64 decoder skips characters it does not know and accepts base64url, so
  // a typo could silently give a different or shorter key. Only a value that encodes back to
  // exactly itself is accepted.
  if (bytes.length !== KEY_BYTES || bytes.toString("base64") !== raw) {
    return null;
  }
  return new Uint8Array(bytes);
}

/** The rule a dashboard origin breaks, or undefined when it is a valid one. */
export function dashboardOriginRule(value: string): string | undefined {
  const url = new URL(value);
  // Security: CORS with credentials compares origins as exact strings, so only a bare origin
  // can ever match; emailed links are checked against it too. Plain http only for local work.
  if (url.origin !== value) {
    return "must be an origin only (no path, query or slash)";
  }
  if (url.protocol === "http:" && url.hostname !== "localhost") {
    return "must use https: unless the host is localhost";
  }
  return undefined;
}
