import { CONTROL_CHARACTER, invalidInput } from "./validation-error.ts";

const MAX_LENGTH = 512;

/**
 * Where to send the browser after sign-in: a path inside the dashboard, never another site.
 * The redirect host always comes from config (DASHBOARD_ORIGIN); this class makes sure the
 * path cannot change that host. It blocks open redirects such as `//evil.com` (protocol-
 * relative), `/\evil.com` (browsers read `\` as `/`) and their percent-encoded forms.
 */
export class ReturnPath {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
    Object.freeze(this);
  }

  static default(): ReturnPath {
    return new ReturnPath("/");
  }

  static create(raw: string): ReturnPath {
    if (raw.length > MAX_LENGTH) {
      throw invalidInput(`return path must be at most ${String(MAX_LENGTH)} characters`);
    }
    assertSafePath(raw);

    // Check again after one decode, so `/%2F%2Fevil.com` or `/%0d%0a…` cannot slip through
    // a later step that decodes the path.
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // Malformed percent-encoding: refuse instead of passing an undecodable path on.
      throw invalidInput("return path has malformed percent-encoding");
    }
    assertSafePath(decoded);

    // Store the path as received; it was safe both before and after decoding.
    return new ReturnPath(raw);
  }
}

function assertSafePath(path: string): void {
  // Starting with exactly one "/" also rules out schemes such as "https:" or "javascript:".
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw invalidInput("return path must be a path starting with a single /");
  }
  if (path.includes("\\")) {
    throw invalidInput("return path must not contain a backslash");
  }
  if (CONTROL_CHARACTER.test(path)) {
    throw invalidInput("return path must not contain control characters");
  }
}
