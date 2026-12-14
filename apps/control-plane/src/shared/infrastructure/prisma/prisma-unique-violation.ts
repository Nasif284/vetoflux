import { Prisma } from "../../../generated/prisma/client.ts";

const UNIQUE_VIOLATION = "23505";
// P2002 comes from model queries, P2010 from raw ones, so Postgres's code and message decide.
const PRISMA_CODES = ["P2002", "P2010"];

/** True on a unique violation of `indexName`, read from Postgres's message (RLS hides keys). */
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
