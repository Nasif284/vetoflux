export interface IConnectionUrlParts {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export function buildConnectionUrl(parts: IConnectionUrlParts): string {
  for (const key of ["host", "database", "user", "password"] as const) {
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
