import { Prisma } from "../../../../generated/prisma/client.ts";

const UNIQUE_VIOLATION = "23505";

/**
 * True when `error` is a Postgres unique violation on the index named `indexName`.
 * Under row-level security Postgres leaves out the key detail, so the pg adapter cannot report
 * the columns; the index name is read from Postgres's own message instead. If that message ever
 * changes form this returns false, and the caller treats the error as a server fault.
 */
export function isUniqueViolationOf(error: unknown, indexName: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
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
