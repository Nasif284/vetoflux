export interface ConnectionUrlParts {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

/**
 * A `postgresql://` URL. Built with the URL API so a password with `@`, `:` or `/` is
 * percent-encoded instead of breaking the URL or pointing it at another host.
 */
export function buildConnectionUrl(parts: ConnectionUrlParts): string {
  for (const key of ["host", "database", "user", "password"] as const) {
    // Security: an empty password would make the URL connect without one, if the server allowed it.
    if (parts[key] === "") {
      throw new Error(`buildConnectionUrl: ${key} is empty`);
    }
  }
  const url = new URL("postgresql://placeholder");
  url.hostname = parts.host;
  url.port = String(parts.port);
  url.pathname = `/${encodeURIComponent(parts.database)}`;
  url.username = encodeURIComponent(parts.user);
  url.password = encodeURIComponent(parts.password);
  return url.toString();
}
