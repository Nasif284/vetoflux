import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { isDatabaseUnavailable } from "./database-errors.ts";

function withCode(code: string): Error {
  return Object.assign(new Error("boom"), { code });
}

const UNAVAILABLE_CODES = [
  // Prisma: cannot reach, pool or query timeout, server closed, transaction problems
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
  "P2028",
  // Postgres: connection exceptions (class 08), shutdown, startup, too many connections
  "08000",
  "08006",
  "57P01",
  "57P03",
  "53300",
  // statement timeout and lock timeout
  "57014",
  "55P03",
  // Node network errors
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
];

describe("isDatabaseUnavailable", () => {
  it.each(UNAVAILABLE_CODES)("is true for an error with code %s", (code) => {
    expect(isDatabaseUnavailable(withCode(code))).toBe(true);
  });

  it.each(UNAVAILABLE_CODES)("is true when code %s is on error.cause", (code) => {
    expect(isDatabaseUnavailable(new Error("outer", { cause: withCode(code) }))).toBe(true);
  });

  it("is true when the code is two levels down the cause chain", () => {
    const inner = withCode("ECONNREFUSED");
    const middle = new Error("middle", { cause: inner });
    expect(isDatabaseUnavailable(new Error("outer", { cause: middle }))).toBe(true);
  });

  it.each(["23505", "P2002", "42P01"])("is false for the data error %s", (code) => {
    expect(isDatabaseUnavailable(withCode(code))).toBe(false);
  });

  it("is false for a plain Error", () => {
    expect(isDatabaseUnavailable(new Error("boom"))).toBe(false);
  });

  it("is false for a DomainError", () => {
    expect(isDatabaseUnavailable(new DomainError("VF_CONFLICT", "email is taken"))).toBe(false);
  });

  it("is false for null and for a string", () => {
    expect(isDatabaseUnavailable(null)).toBe(false);
    expect(isDatabaseUnavailable("ECONNREFUSED")).toBe(false);
  });
});
