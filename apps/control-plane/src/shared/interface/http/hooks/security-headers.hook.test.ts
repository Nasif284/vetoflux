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
import { SECURITY_HEADERS, securityHeadersHook } from "./security-headers.hook.ts";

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

const EXPECTED_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-site",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

describe("security headers hook", () => {
  it.each([
    ["a 200", "/things/1", 200],
    ["a 401", "/unauthenticated", 401],
    ["an unknown route 404", "/no-such-route", 404],
    ["a 500", "/boom", 500],
  ])("%s response carries all six security headers", async (_name, url, status) => {
    const { nest } = await setup();

    const response = await nest.inject({ method: "GET", url });

    expect(response.statusCode).toBe(status);
    for (const [name, value] of Object.entries(EXPECTED_HEADERS)) {
      expect(response.headers[name]).toBe(value);
    }
  });

  it("does not send x-powered-by", async () => {
    const { nest } = await setup();

    const response = await nest.inject({ method: "GET", url: "/things/1" });

    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("SECURITY_HEADERS holds exactly the six lowercase headers", () => {
    expect(SECURITY_HEADERS).toEqual(EXPECTED_HEADERS);
  });
});
