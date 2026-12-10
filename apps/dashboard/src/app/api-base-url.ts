import { z } from "zod";

export type ApiBaseUrlResult =
  { ok: true; origin: string } | { ok: false; message: "The dashboard is not configured" };

// Security: only an exact http(s) origin (no path, query, hash, or trailing slash) is accepted
// from VITE_API_BASE_URL, so CSP connect-src and API requests cannot be aimed elsewhere.
const apiBaseUrlSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value, ctx): string => {
    try {
      const url = new URL(value);
      if ((url.protocol !== "http:" && url.protocol !== "https:") || url.origin !== value) {
        ctx.addIssue({ code: "custom", message: "The dashboard is not configured" });
        return z.NEVER;
      }
      return url.origin;
    } catch {
      ctx.addIssue({ code: "custom", message: "The dashboard is not configured" });
      return z.NEVER;
    }
  });

export function parseApiBaseUrl(raw: unknown): ApiBaseUrlResult {
  const parsed = apiBaseUrlSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: "The dashboard is not configured" };
  }
  return { ok: true, origin: parsed.data };
}
