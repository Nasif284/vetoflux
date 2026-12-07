import { Controller, Get, Post, Req } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { newUuidV7 } from "../../../infrastructure/system/uuidv7.ts";
import { S4_REDACT_PATHS } from "../../../infrastructure/logging/redact-paths.ts";
import { GlobalErrorFilter } from "../filters/error.filter.ts";
import { createRequestContextHook, requestLoggerOf } from "./request-context.hook.ts";
import { createRequestLoggingHook } from "./request-logging.hook.ts";
import { securityHeadersHook } from "./security-headers.hook.ts";

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

function parseLines(raw: string[]): Record<string, unknown>[] {
  return raw
    .join("")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => asRecord(JSON.parse(line)));
}

@Controller()
class FixtureController {
  @Get("things/:id")
  thing(): { ok: boolean } {
    return { ok: true };
  }

  @Get("workspaces/:ws/things")
  workspaceThings(): { ok: boolean } {
    return { ok: true };
  }

  @Get("boom")
  boom(): never {
    throw new Error("kaboom");
  }

  @Get("missing")
  missing(): never {
    throw new DomainError("VF_NOT_FOUND", "Not found");
  }

  @Get("unauthenticated")
  unauthenticated(): never {
    throw new DomainError("VF_UNAUTHENTICATED", "Sign in");
  }

  @Post("echo")
  echo(): { ok: boolean } {
    return { ok: true };
  }

  @Get("inside")
  inside(@Req() request: unknown): { ok: boolean } {
    requestLoggerOf(request)?.info("inside handler");
    return { ok: true };
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function setup(): Promise<{ nest: NestFastifyApplication; raw: string[] }> {
  const raw: string[] = [];
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: {
      write(line: string): void {
        raw.push(line);
      },
    },
  });
  const moduleRef = await Test.createTestingModule({ controllers: [FixtureController] }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({
      genReqId: () => newUuidV7(),
      requestIdHeader: false,
      logger: false,
    }),
  );
  created.useLogger(false);
  created.useGlobalFilters(new GlobalErrorFilter(logger));
  const fastify = created.getHttpAdapter().getInstance();
  fastify.addHook("onRequest", createRequestContextHook(logger));
  fastify.addHook("onRequest", securityHeadersHook);
  fastify.addHook("onResponse", createRequestLoggingHook(logger));
  await created.init();
  await fastify.ready();
  app = created;
  return { nest: created, raw };
}

function completedLines(raw: string[]): Record<string, unknown>[] {
  return parseLines(raw).filter((entry) => entry["msg"] === "request completed");
}

function onlyCompletedLine(raw: string[]): Record<string, unknown> {
  const lines = completedLines(raw);
  if (lines.length !== 1) {
    throw new Error(`expected exactly one request completed line, got ${String(lines.length)}`);
  }
  return asRecord(lines[0]);
}

describe("request logging hook", () => {
  it("writes exactly one info line with the route pattern, not the URL", async () => {
    const { nest, raw } = await setup();

    const response = await nest.inject({
      method: "GET",
      url: "/things/123?token=secret-query-value",
    });

    const line = onlyCompletedLine(raw);
    expect(line["level"]).toBe(30);
    expect(line["request_id"]).toBe(response.headers["x-request-id"]);
    expect(line["method"]).toBe("GET");
    expect(line["route"]).toBe("/things/:id");
    expect(line["status"]).toBe(200);
    expect(typeof line["duration_ms"]).toBe("number");
    expect(Number(line["duration_ms"])).toBeGreaterThanOrEqual(0);
  });

  it("logs route null and status 404 for an unknown route", async () => {
    const { nest, raw } = await setup();

    await nest.inject({ method: "GET", url: "/no-such-route" });

    const line = onlyCompletedLine(raw);
    expect(line["route"]).toBeNull();
    expect(line["status"]).toBe(404);
  });

  it("logs status 500 for a failing handler", async () => {
    const { nest, raw } = await setup();

    await nest.inject({ method: "GET", url: "/boom" });

    const line = completedLines(raw).at(-1);
    expect(line?.["status"]).toBe(500);
  });

  it("logs the workspace route pattern and not the workspace value", async () => {
    const { nest, raw } = await setup();

    await nest.inject({ method: "GET", url: "/workspaces/ws-secret-id-77/things" });

    const line = onlyCompletedLine(raw);
    expect(line["route"]).toBe("/workspaces/:ws/things");
    expect(JSON.stringify(line)).not.toContain("ws-secret-id-77");
  });

  it("never logs the query, auth header, cookie or body, nor url/query/headers/body keys", async () => {
    const { nest, raw } = await setup();

    await nest.inject({
      method: "GET",
      url: "/things/123?token=secret-query-value",
      headers: {
        authorization: "Bearer secret-auth-token",
        cookie: "sid=secret-cookie-value",
      },
    });
    await nest.inject({
      method: "POST",
      url: "/echo",
      payload: { password: "secret-body-value" },
    });

    const logged = raw.join("");
    expect(logged).not.toContain("secret-query-value");
    expect(logged).not.toContain("secret-auth-token");
    expect(logged).not.toContain("secret-cookie-value");
    expect(logged).not.toContain("secret-body-value");
    expect(completedLines(raw)).toHaveLength(2);
    for (const line of parseLines(raw)) {
      for (const key of ["url", "query", "headers", "body"]) {
        expect(line).not.toHaveProperty(key);
      }
    }
  });
});
