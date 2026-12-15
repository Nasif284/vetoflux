import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { FakeDependencyProbe } from "../../../../../../test/fakes/health/services/fake-dependency-probe.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { IS_PUBLIC_KEY } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { CheckReadinessUseCase } from "../../../application/use-cases/check-readiness.use-case.ts";
import { CHECK_READINESS } from "../../../application/ports/use-cases/check-readiness.use-case.port.ts";
import { HealthController } from "./health.controller.ts";

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function setup(
  probes: FakeDependencyProbe[],
  timeoutMs = 1000,
): Promise<NestFastifyApplication> {
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {
        // Discard log lines: these tests check responses, not logs.
      },
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [
      { provide: CHECK_READINESS, useValue: new CheckReadinessUseCase({ probes, timeoutMs }) },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
      { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return created;
}

function errorOf(response: { json(): unknown }): Record<string, unknown> {
  const body: unknown = response.json();
  const error: unknown =
    typeof body === "object" && body !== null
      ? Object.getOwnPropertyDescriptor(body, "error")?.value
      : undefined;
  if (typeof error !== "object" || error === null) {
    throw new Error("expected an error object");
  }
  return Object.fromEntries(Object.entries(error));
}

describe("HealthController", () => {
  it("readyz returns 503 when the probe fails", async () => {
    const nest = await setup([new FakeDependencyProbe("postgres", "failing")]);

    const response = await nest.inject({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(503);
    const body = errorOf(response);
    expect(body["code"]).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(body["details"]).toEqual([{ field: "postgres", rule: "unavailable" }]);
  });

  it("readyz returns 503 when the probe exceeds the timeout", async () => {
    const nest = await setup([new FakeDependencyProbe("postgres", "hanging")], 100);

    const response = await nest.inject({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(503);
    const body = errorOf(response);
    expect(body["code"]).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(body["details"]).toEqual([{ field: "postgres", rule: "unavailable" }]);
  });

  it("readyz error body names the failed check but no error text", async () => {
    const probe = new FakeDependencyProbe("postgres", "ok");
    probe.check = (): Promise<void> =>
      Promise.reject(
        new Error("password authentication failed for user s4_app at db.internal:5432"),
      );
    const nest = await setup([probe]);

    const response = await nest.inject({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(503);
    expect(response.body).toContain("postgres");
    for (const secret of ["password", "db.internal", "5432", "s4_app"]) {
      expect(response.body).not.toContain(secret);
    }
  });

  it("after shutdown starts, healthz returns 503 draining and readyz returns 503", async () => {
    const probe = new FakeDependencyProbe("postgres", "ok");
    const nest = await setup([probe]);

    nest.get(HealthController).beforeApplicationShutdown();

    const health = await nest.inject({ method: "GET", url: "/healthz" });
    expect(health.statusCode).toBe(503);
    expect(health.json()).toEqual({ status: "draining" });

    const ready = await nest.inject({ method: "GET", url: "/readyz" });
    expect(ready.statusCode).toBe(503);
    expect(errorOf(ready)["code"]).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(probe.calls).toBe(0);
  });

  it("healthz returns 200 ok", async () => {
    const nest = await setup([new FakeDependencyProbe("postgres", "ok")]);

    const response = await nest.inject({ method: "GET", url: "/healthz" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("readyz returns 200 ready with checks", async () => {
    const nest = await setup([new FakeDependencyProbe("postgres", "ok")]);

    const response = await nest.inject({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ready", checks: { postgres: "ok" } });
  });

  it("both routes are public", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, HealthController)).toBe(true);
  });
});
