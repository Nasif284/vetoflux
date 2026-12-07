import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { toErrorResponse } from "./http-error.ts";

const REQUEST_ID = "req-1";

function collectingLogger(): {
  logger: ReturnType<typeof createLogger>;
  lines: () => Record<string, unknown>[];
} {
  const raw: string[] = [];
  const logger = createLogger({
    service: "control-plane-test",
    level: "info",
    destination: { write: (line: string) => void raw.push(line) },
  });
  return { logger, lines: () => raw.map((line) => JSON.parse(line) as Record<string, unknown>) };
}

describe("toErrorResponse", () => {
  it("answers VF_DEPENDENCY_UNAVAILABLE with 503, retryable, and a generic message", () => {
    const { logger } = collectingLogger();

    const { status, body } = toErrorResponse(
      new DomainError("VF_DEPENDENCY_UNAVAILABLE", "pg pool timeout at 10.0.0.5"),
      REQUEST_ID,
      logger,
    );

    expect(status).toBe(503);
    expect(body.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(body.retryable).toBe(true);
    expect(body.message).not.toContain("pg pool timeout");
    expect(body.message).not.toContain("10.0.0.5");
    expect(body.message).not.toBe("");
  });

  it("logs the cause of a dependency failure at error level or above", () => {
    const { logger, lines } = collectingLogger();

    toErrorResponse(
      new DomainError("VF_DEPENDENCY_UNAVAILABLE", "pg pool timeout at 10.0.0.5"),
      REQUEST_ID,
      logger,
    );

    const errorLines = lines().filter((line) => Number(line["level"]) >= 50);
    expect(errorLines.some((line) => JSON.stringify(line).includes("pg pool timeout"))).toBe(true);
  });

  it("still answers VF_INTERNAL_ERROR with 500 and the generic message", () => {
    const { logger } = collectingLogger();

    const { status, body } = toErrorResponse(
      new DomainError("VF_INTERNAL_ERROR", "stored row is invalid"),
      REQUEST_ID,
      logger,
    );

    expect(status).toBe(500);
    expect(body.code).toBe("VF_INTERNAL_ERROR");
    expect(body.message).toBe("An unexpected error occurred.");
  });

  it("answers an unknown error with 500 VF_INTERNAL_ERROR and the generic message", () => {
    const { logger } = collectingLogger();

    const { status, body } = toErrorResponse(new Error("secret"), REQUEST_ID, logger);

    expect(status).toBe(500);
    expect(body.code).toBe("VF_INTERNAL_ERROR");
    expect(body.message).toBe("An unexpected error occurred.");
  });
});
