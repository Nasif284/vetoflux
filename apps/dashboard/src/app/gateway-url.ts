import { z } from "zod";

const DEFAULT_GATEWAY_URL = "https://gateway.vetoflux.dev";
// A URL may hold characters that a shell runs, such as `$()`, and people paste the snippets.
const PLAIN_HOST = /^[a-z0-9.-]+$/;
const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1"];

// Security: people send their API key to this address, so only a plain https origin is accepted.
const gatewayUrlSchema = z.string().refine((value) => {
  try {
    const { protocol, origin, hostname } = new URL(value);
    const isLocal = protocol === "http:" && LOCAL_HOSTS.includes(hostname);
    return origin === value && PLAIN_HOST.test(hostname) && (protocol === "https:" || isLocal);
  } catch {
    return false;
  }
});

/** The default when nothing is set; null when the value can't be used. */
export function parseGatewayUrl(raw: unknown): string | null {
  if (raw === undefined || raw === "") {
    return DEFAULT_GATEWAY_URL;
  }
  const parsed = gatewayUrlSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
