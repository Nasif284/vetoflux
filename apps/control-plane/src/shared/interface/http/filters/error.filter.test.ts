import { Controller, Get } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { S4_REDACT_PATHS } from "../../../infrastructure/logging/redact-paths.ts";
import { GlobalErrorFilter } from "./error.filter.ts";

type LogLine = Record<string, unknown>;

const CAUSE_TEXT = "password=hunter2";

class DatabaseUnreachable extends Error {
  readonly code = "P1001";
}

@Controller("fixture")
class FixtureController {
  @Get("boom")
  boom(): never {
    throw new Error("connection to postgres://user:pw@db failed");
  }

  @Get("missing")
  missing(): never {
    throw new DomainError("VF_NOT_FOUND", "Agent not found");
  }

  @Get("denied-by-crash")
  deniedByCrash(): never {
    throw new DomainError("VF_UNAUTHENTICATED", "Authentication required", {
      cause: new DatabaseUnreachable(CAUSE_TEXT),
    });
  }

  @Get("rate-limited")
  rateLimited(): never {
    throw new DomainError("VF_RATE_LIMITED", "Too many requests", { retryAfterSeconds: 2400 });
  }

  @Get("rate-limited-without-retry")
  rateLimitedWithoutRetry(): never {
    throw new DomainError("VF_RATE_LIMITED", "Too many requests");
  }

  @Get("other-code-with-retry")
  otherCodeWithRetry(): never {
    throw new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Try again in a moment.", {
      retryAfterSeconds: 30,
    });
  }

  @Get("with-cause")
  withCause(): never {
    throw new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Database is down", {
      cause: new Error(CAUSE_TEXT),
    });
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function setup(): Promise<{
  nest: NestFastifyApplication;
  lines: LogLine[];
  raw: string[];
}> {
  const lines: LogLine[] = [];
  const raw: string[] = [];
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: {
      write(line: string): void {
        raw.push(line);
        lines.push(JSON.parse(line) as LogLine);
      },
    },
  });
  const moduleRef = await Test.createTestingModule({ controllers: [FixtureController] }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  created.useGlobalFilters(new GlobalErrorFilter(logger));
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return { nest: created, lines, raw };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

function onlyLine(lines: LogLine[]): LogLine {
  expect(lines).toHaveLength(1);
  const line = lines[0];
  if (line === undefined) {
    throw new Error("no log line was written");
  }
  return line;
}

describe("GlobalErrorFilter", () => {
  it("an unexpected error returns a generic 500 and logs the error at level error", async () => {
    const { nest, lines } = await setup();

    const response = await nest.inject({ method: "GET", url: "/fixture/boom" });

    expect(response.statusCode).toBe(500);
    const body = asRecord(response.json());
    const error = asRecord(body["error"]);
    expect(body["statusCode"]).toBe(500);
    expect(error["code"]).toBe("VF_INTERNAL");
    expect(body["message"]).toBe("Internal error");
    expect(typeof error["requestId"]).toBe("string");
    expect(error["requestId"]).not.toBe("");
    expect(response.body).not.toContain("postgres");
    expect(response.body).not.toContain("stack");
    const line = onlyLine(lines);
    expect(line["level"]).toBe(50);
    expect(line["request_id"]).toBe(error["requestId"]);
    expect(asRecord(line["err"])["stack"]).toBeDefined();
  });

  it("a DomainError returns its mapped response and logs only its code at level info", async () => {
    const { nest, lines } = await setup();

    const response = await nest.inject({ method: "GET", url: "/fixture/missing" });

    expect(response.statusCode).toBe(404);
    const body = asRecord(response.json());
    const error = asRecord(body["error"]);
    expect(body).toMatchObject({
      statusCode: 404,
      message: "Agent not found",
      error: { code: "VF_NOT_FOUND", ruleId: null, retryable: false },
    });
    const line = onlyLine(lines);
    expect(line["level"]).toBe(30);
    expect(line["error_code"]).toBe("VF_NOT_FOUND");
    expect(line["request_id"]).toBe(error["requestId"]);
    expect("err" in line).toBe(false);
  });

  it("the cause of a known error is neither logged nor returned", async () => {
    const { nest, raw } = await setup();

    const response = await nest.inject({ method: "GET", url: "/fixture/with-cause" });

    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain("hunter2");
    expect(raw.join("")).not.toContain("hunter2");
  });

  it("a known error caused by a crash logs the cause's type and code at warn, never its message", async () => {
    const { nest, lines, raw } = await setup();

    const response = await nest.inject({ method: "GET", url: "/fixture/denied-by-crash" });

    expect(response.statusCode).toBe(401);
    const line = onlyLine(lines);
    expect(line["level"]).toBe(40);
    expect(line["error_code"]).toBe("VF_UNAUTHENTICATED");
    expect(line["cause_type"]).toBe("DatabaseUnreachable");
    expect(line["cause_code"]).toBe("P1001");
    expect(raw.join("")).not.toContain("hunter2");
  });

  it("an unknown route returns 404 VF_NOT_FOUND in the API error shape", async () => {
    const { nest } = await setup();

    const response = await nest.inject({ method: "GET", url: "/nope" });

    expect(response.statusCode).toBe(404);
    const error = asRecord(asRecord(response.json())["error"]);
    expect(error["code"]).toBe("VF_NOT_FOUND");
    expect(error["ruleId"]).toBeNull();
    expect(error["retryable"]).toBe(false);
    expect(typeof error["requestId"]).toBe("string");
    expect(response.body).not.toContain("nope");
  });

  it("error responses are application/json", async () => {
    const { nest } = await setup();

    const response = await nest.inject({ method: "GET", url: "/fixture/missing" });

    expect(String(response.headers["content-type"])).toContain("application/json");
  });

  it("sets Retry-After only for VF_RATE_LIMITED errors that carry retryAfterSeconds, and never changes the body", async () => {
    const { nest } = await setup();

    const limited = await nest.inject({ method: "GET", url: "/fixture/rate-limited" });
    const plain = await nest.inject({ method: "GET", url: "/fixture/rate-limited-without-retry" });
    const other = await nest.inject({ method: "GET", url: "/fixture/other-code-with-retry" });

    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBe("2400");
    expect(plain.statusCode).toBe(429);
    expect(plain.headers["retry-after"]).toBeUndefined();
    expect(other.statusCode).toBe(503);
    expect(other.headers["retry-after"]).toBeUndefined();

    const withoutRequestId = (body: unknown): Record<string, unknown> => {
      const record = asRecord(body);
      const error = asRecord(record["error"]);
      delete error["requestId"];
      return { ...record, error };
    };
    expect(withoutRequestId(limited.json())).toStrictEqual(withoutRequestId(plain.json()));
    expect(limited.body).not.toContain("2400");
  });
});
