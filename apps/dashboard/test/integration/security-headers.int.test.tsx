import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { previewSecurityHeaders } from "../../config/security-headers.ts";
import { renderApp } from "../support/render-app.tsx";

describe("security headers and startup configuration", () => {
  it("the production headers forbid framing, inline scripts and connections to anything but the API origin", () => {
    const apiOrigin = "https://api.vetoflux.dev";
    const headers = previewSecurityHeaders(apiOrigin);

    const csp = headers["Content-Security-Policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain(`connect-src 'self' ${apiOrigin}`);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");

    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("no-referrer");
    expect(headers["Permissions-Policy"]).toBeDefined();
    expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
  });

  it("index.html sets the referrer policy to no-referrer and loads no third-party resource", () => {
    const htmlPath = resolve(import.meta.dirname, "../../index.html");
    const html = readFileSync(htmlPath, "utf8");

    expect(html).toMatch(/<meta\s+name=["']referrer["']\s+content=["']no-referrer["']\s*\/?>/i);
    expect(html).not.toMatch(/https?:\/\//i);
  });

  it('a missing or malformed VITE_API_BASE_URL shows "The dashboard is not configured" and sends no request', () => {
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchSpy);

    const badInputs: unknown[] = [
      undefined,
      "",
      "   ",
      "not-a-url",
      "ftp://api.vetoflux.dev",
      "javascript:alert(1)",
      "https://api.vetoflux.dev/api/v1",
      "https://api.vetoflux.dev?foo=bar",
      "https://api.vetoflux.dev#hash",
    ];

    try {
      for (const bad of badInputs) {
        const app = renderApp({ apiBaseUrl: bad, initialEntries: ["/app"] });
        expect(screen.getByText(/the dashboard is not configured/i)).toBeInTheDocument();
        app.unmount();
      }

      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
