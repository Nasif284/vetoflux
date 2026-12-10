import { describe, expect, it } from "vitest";
import { Prisma } from "../../../generated/prisma/client.ts";
import { isUniqueViolationOf } from "./prisma-unique-violation.ts";

// The shape Prisma's pg adapter gives: P2002 from model queries, P2010 from $executeRaw.
function prismaError(
  code: string,
  originalCode: string,
  originalMessage: string,
): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("query failed", {
    code,
    clientVersion: "test",
    meta: { driverAdapterError: { cause: { originalCode, originalMessage } } },
  });
}

const SLUG_MESSAGE = 'duplicate key value violates unique constraint "uq_workspaces__slug"';

describe("isUniqueViolationOf", () => {
  it("recognises a unique violation from a model query (P2002)", () => {
    expect(
      isUniqueViolationOf(prismaError("P2002", "23505", SLUG_MESSAGE), "uq_workspaces__slug"),
    ).toBe(true);
  });

  it("recognises a unique violation from a raw query (P2010)", () => {
    expect(
      isUniqueViolationOf(prismaError("P2010", "23505", SLUG_MESSAGE), "uq_workspaces__slug"),
    ).toBe(true);
  });

  it("rejects a violation of another index", () => {
    expect(
      isUniqueViolationOf(prismaError("P2010", "23505", SLUG_MESSAGE), "uq_users__email"),
    ).toBe(false);
  });

  it("rejects a raw query that failed for another reason", () => {
    expect(
      isUniqueViolationOf(
        prismaError("P2010", "42501", 'permission denied for table "uq_workspaces__slug"'),
        "uq_workspaces__slug",
      ),
    ).toBe(false);
  });

  it("rejects other Prisma error codes", () => {
    expect(
      isUniqueViolationOf(prismaError("P2025", "23505", SLUG_MESSAGE), "uq_workspaces__slug"),
    ).toBe(false);
  });

  it("rejects errors that are not Prisma errors", () => {
    expect(isUniqueViolationOf(new Error(SLUG_MESSAGE), "uq_workspaces__slug")).toBe(false);
  });
});
