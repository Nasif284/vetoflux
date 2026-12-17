/**
 * Reads #token= from the URL fragment once and strips the fragment from history
 * so the sign-up token never leaks via Referer, browser history, or screenshots.
 */
export function consumeFragmentToken(routerHash: string): string | null {
  const windowHash = typeof window !== "undefined" ? window.location.hash : "";
  const rawHash = windowHash.length > 0 ? windowHash : routerHash;

  if (typeof window !== "undefined" && window.location.hash.length > 0) {
    // Security: remove #token= before anything renders so it never lingers in the address bar.
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  }

  if (!rawHash.startsWith("#")) {
    return null;
  }

  const params = new URLSearchParams(rawHash.slice(1));
  const token = params.get("token");
  if (token === null) {
    return null;
  }
  const trimmed = token.trim();
  return trimmed.length > 0 ? trimmed : null;
}
