/**
 * Sanitizes a post-auth redirect target so only same-origin relative paths are allowed.
 * Rejects protocol-relative URLs, backslashes, schemes, and control characters.
 */
export function cleanReturnPath(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) {
    return "/app";
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) {
    return "/app";
  }
  if (trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/app";
  }
  // Security: reject ASCII control characters (0x00-0x1F, 0x7F) that browsers may strip before parsing.
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return "/app";
    }
  }
  try {
    const parsed = new URL(trimmed, "https://vetoflux.invalid");
    if (parsed.origin !== "https://vetoflux.invalid") {
      return "/app";
    }
    const result = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    // Security: dot-segment normalization (e.g. /.//evil.example) can collapse to a protocol-relative //.
    if (result.startsWith("//") || result.includes("\\")) {
      return "/app";
    }
    return result;
  } catch {
    return "/app";
  }
}
