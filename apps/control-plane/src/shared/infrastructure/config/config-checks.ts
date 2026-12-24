const KEY_BYTES = 32;

export const KEY_RULE = "must be standard base64 of exactly 32 bytes";

// Stored as kek_id on every credential row, so the prefix says the row was wrapped locally.
export const LOCAL_KMS_KEY_ID_PATTERN = /^local-[a-z0-9-]{1,32}$/;
export const LOCAL_KMS_KEY_ID_RULE = "must match ^local-[a-z0-9-]{1,32}$";

export const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "::1"];

export function decodeKey(raw: string): Uint8Array | null {
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length !== KEY_BYTES || bytes.toString("base64") !== raw) {
    return null;
  }
  return new Uint8Array(bytes);
}

export function dashboardOriginRule(value: string): string | undefined {
  const url = new URL(value);
  if (url.origin !== value) {
    return "must be an origin only (no path, query or slash)";
  }
  if (url.protocol === "http:" && url.hostname !== "localhost") {
    return "must use https: unless the host is localhost";
  }
  return undefined;
}
