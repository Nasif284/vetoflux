import { Prisma } from "../../../generated/prisma/client.ts";

const UNIQUE_VIOLATION = "23505";
// P2002 comes from model queries; a raw query ($executeRaw) reports every failure as P2010, so
// the Postgres code and message below decide for both.
const PRISMA_CODES = ["P2002", "P2010"];

/**
 * True when `error` is a Postgres unique violation on the index named `indexName`.
 * Under row-level security Postgres leaves out the key detail, so the pg adapter cannot report
 * the columns; the index name is read from Postgres's own message instead. If that message ever
 * changes form this returns false, and the caller treats the error as a server fault.
 */
export function isUniqueViolationOf(error: unknown, indexName: string): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    !PRISMA_CODES.includes(error.code)
  ) {
    return false;
  }
  const cause = field(field(error.meta, "driverAdapterError"), "cause");
  const message = field(cause, "originalMessage");
  return (
    field(cause, "originalCode") === UNIQUE_VIOLATION &&
    typeof message === "string" &&
    message.endsWith(`unique constraint "${indexName}"`)
  );
}

// Prisma types `meta` loosely, so each level is checked before it is read.
function field(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  return (value as Record<string, unknown>)[name];
}
