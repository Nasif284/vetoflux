// Tells "the database is unavailable" apart from every other database error, so S4 can answer
// 503 VF_DEPENDENCY_UNAVAILABLE (retryable) for an outage or a timeout, as spec §10 asks, and
// keep 500 for real bugs. Either way the request fails: nothing here ever lets one through.

/** Prisma's codes for "could not reach the database", pool and transaction timeouts. */
const PRISMA_CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024", "P2028"]);

/**
 * Postgres SQLSTATEs that mean the server is unreachable, shutting down, out of connections,
 * or that a statement or lock wait hit S4's time limit (statement_timeout, lock_timeout).
 */
const POSTGRES_CODES = new Set(["57P01", "57P02", "57P03", "53300", "57014", "55P03"]);
const POSTGRES_CONNECTION_CLASS = "08"; // connection exceptions: 08000, 08006, ...

/** Network errors from Node's socket layer. */
const NETWORK_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

// Prisma wraps driver errors: the code can sit on the error, on `meta` or deeper in `cause`.
const MAX_DEPTH = 5;

export function isDatabaseUnavailable(error: unknown): boolean {
  return codesOf(error, 0).some(isUnavailableCode);
}

function isUnavailableCode(code: string): boolean {
  return (
    PRISMA_CODES.has(code) ||
    POSTGRES_CODES.has(code) ||
    NETWORK_CODES.has(code) ||
    (code.length === 5 && code.startsWith(POSTGRES_CONNECTION_CLASS))
  );
}

/** Every `code` or `originalCode` string found on the error, its `meta` and its causes. */
function codesOf(value: unknown, depth: number): string[] {
  if (depth > MAX_DEPTH || typeof value !== "object" || value === null) {
    return [];
  }
  const codes: string[] = [];
  for (const key of ["code", "originalCode"]) {
    const code: unknown = Reflect.get(value, key);
    if (typeof code === "string") {
      codes.push(code);
    }
  }
  for (const key of ["meta", "cause", "driverAdapterError"]) {
    codes.push(...codesOf(Reflect.get(value, key), depth + 1));
  }
  return codes;
}
