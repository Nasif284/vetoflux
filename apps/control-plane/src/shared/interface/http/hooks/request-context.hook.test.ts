import { Controller, Get, Post, Req } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { newUuidV7 } from "../../../infrastructure/system/uuidv7.ts";
import { S4_REDACT_PATHS } from "../../../infrastructure/logging/redact-paths.ts";
import { GlobalErrorFilter } from "../filters/error.filter.ts";
import { requestLoggerOf, createRequestContextHook } from "./request-context.hook.ts";
import { createRequestLoggingHook } from "./request-logging.hook.ts";
import { securityHeadersHook } from "./security-headers.hook.ts";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

function headerOf(response: { headers: Record<string, unknown> }, name: string): string {
  const value = response.headers[name];
  if (typeof value !== "string") {
    throw new Error(`expected header ${name}`);
  }
  return value;
}

describe("request context hook", () => {
  it.each([
    ["a 200", "/things/1"],
    ["a domain 404", "/missing"],
    ["an unknown route 404", "/no-such-route"],
    ["a 500", "/boom"],
  ])("%s response has an x-request-id that is a UUIDv7", async (_name, url) => {
    const { nest } = await setup();

    const response = await nest.inject({ method: "GET", url });

    expect(headerOf(response, "x-request-id")).toMatch(UUID_V7);
  });

  it("ignores an inbound x-request-id and never logs it", async () => {
    const { nest, raw } = await setup();

    const response = await nest.inject({
      method: "GET",
      url: "/boom",
      headers: { "x-request-id": "attacker-chosen" },
    });

    const id = headerOf(response, "x-request-id");
    expect(id).not.toBe("attacker-chosen");
    expect(id).toMatch(UUID_V7);
    expect(raw.join("")).not.toContain("attacker-chosen");
    expect(response.body).not.toContain("attacker-chosen");
  });

  it("gives two requests different IDs", async () => {
    const { nest } = await setup();

    const first = await nest.inject({ method: "GET", url: "/things/1" });
    const second = await nest.inject({ method: "GET", url: "/things/1" });

    expect(headerOf(first, "x-request-id")).not.toBe(headerOf(second, "x-request-id"));
  });

  it.each([
    ["500", "/boom"],
    ["404", "/missing"],
  ])("the %s error body requestId equals the x-request-id header", async (_name, url) => {
    const { nest } = await setup();

    const response = await nest.inject({ method: "GET", url });

    const error = asRecord(asRecord(response.json())["error"]);
    expect(error["requestId"]).toBe(headerOf(response, "x-request-id"));
  });

  it("requestLoggerOf returns a child logger whose lines carry the request_id", async () => {
    const { nest, raw } = await setup();

    const response = await nest.inject({ method: "GET", url: "/inside" });

    const line = parseLines(raw).find((entry) => entry["msg"] === "inside handler");
    expect(line?.["request_id"]).toBe(headerOf(response, "x-request-id"));
  });

  it("requestLoggerOf returns undefined for an object without the hook's logger", () => {
    expect(requestLoggerOf({})).toBeUndefined();
    expect(requestLoggerOf(null)).toBeUndefined();
  });
});
