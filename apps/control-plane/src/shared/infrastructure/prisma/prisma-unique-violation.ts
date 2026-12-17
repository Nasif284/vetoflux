import { Prisma } from "../../../generated/prisma/client.ts";

const UNIQUE_VIOLATION = "23505";
const PRISMA_CODES = ["P2002", "P2010"];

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

function field(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  return (value as Record<string, unknown>)[name];
}
