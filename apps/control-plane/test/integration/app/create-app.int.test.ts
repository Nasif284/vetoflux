import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { DatabaseRoleError } from "../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../../builders/config.builder.ts";
import { aTestApp } from "../../builders/test-app.builder.ts";
import { FakeDependencyProbe } from "../../fakes/health/services/fake-dependency-probe.ts";
import { CapturedLogDestination } from "../../fakes/shared/services/captured-log-destination.ts";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

interface ErrorBody {
  statusCode: number;
  message: string;
  error: {
    code: string;
    ruleId: string | null;
    requestId: string;
    retryable: boolean;
    details?: { field: string; rule: string }[];
  };
}

describe("createApp", () => {
  const { adminUrl, urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const migratorUrl = requireUrl(urls, "s4_migrator");
  const dashboardOrigin = "http://localhost:5173";
  const apps: NestFastifyApplication[] = [];

  async function start(databaseUrl: string): Promise<NestFastifyApplication> {
    const app = await aTestApp()
      .withConfig(aConfig().with({ DATABASE_URL: databaseUrl }).build())
      .build();
    apps.push(app);
    return app;
  }

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("startup is refused when connected as the table owner", async () => {
    const migrator: PrismaClient = createPrismaClient(migratorUrl);
    try {
      await migrator.$executeRaw`CREATE TABLE app_owned (id int)`;
      await expect(
        aTestApp()
          .withConfig(aConfig().with({ DATABASE_URL: migratorUrl }).build())
          .build(),
      ).rejects.toBeInstanceOf(DatabaseRoleError);
    } finally {
      await migrator.$executeRaw`DROP TABLE IF EXISTS app_owned`;
      await migrator.$disconnect();
    }
  });

  it("startup is refused for a superuser login", async () => {
    await expect(
      aTestApp()
        .withConfig(aConfig().with({ DATABASE_URL: adminUrl }).build())
        .build(),
    ).rejects.toBeInstanceOf(DatabaseRoleError);
  });

  it("starts and reports not ready when Postgres is unreachable", async () => {
    const app = await start("postgresql://s4_app:x@127.0.0.1:1/vf_control");

    const ready = await app.inject({ method: "GET", url: "/readyz" });
    expect(ready.statusCode).toBe(503);
    expect(ready.json<ErrorBody>().error.code).toBe("VF_DEPENDENCY_UNAVAILABLE");

    const live = await app.inject({ method: "GET", url: "/healthz" });
    expect(live.statusCode).toBe(200);
  });

  it("starts within seconds when the database host drops packets", async () => {
    const startedAt = Date.now();
    // 192.0.2.0/24 is TEST-NET-1: nothing answers, so a connect attempt only ends by timeout.
    const app = await start("postgresql://s4_app:x@192.0.2.1:5432/vf_control");

    expect(Date.now() - startedAt).toBeLessThan(10_000);
    const ready = await app.inject({ method: "GET", url: "/readyz" });
    expect(ready.statusCode).toBe(503);
  }, 30_000);

  it("health routes are at the root, not under /api/v1", async () => {
    const app = await start(appUrl);

    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    const ready = await app.inject({ method: "GET", url: "/readyz" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ status: "ready", checks: { postgres: "ok" } });

    const prefixed = await app.inject({ method: "GET", url: "/api/v1/healthz" });
    expect(prefixed.statusCode).toBe(404);
    expect(prefixed.json<ErrorBody>().error.code).toBe("VF_NOT_FOUND");
  });

  it("an unknown route under /api/v1 returns 404 VF_NOT_FOUND with x-request-id and the security headers", async () => {
    const app = await start(appUrl);

    const response = await app.inject({ method: "GET", url: "/api/v1/does-not-exist" });

    expect(response.statusCode).toBe(404);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe("VF_NOT_FOUND");
    expect(response.headers["x-request-id"]).toBe(body.error.requestId);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["content-security-policy"]).toBeDefined();
  });

  it("CORS preflight from the dashboard origin allows credentials, another origin gets no Access-Control-Allow-Origin", async () => {
    const app = await start(appUrl);

    const preflight = (origin: string) =>
      app.inject({
        method: "OPTIONS",
        url: "/api/v1/anything",
        headers: { origin, "access-control-request-method": "POST" },
      });

    const allowed = await preflight(dashboardOrigin);
    expect(allowed.headers["access-control-allow-origin"]).toBe(dashboardOrigin);
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const foreign = await preflight("https://evil.example");
    expect(foreign.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("each request writes one request log line with request_id, method, route, status and duration_ms through the configured destination", async () => {
    const destination = new CapturedLogDestination();
    const app = await aTestApp()
      .withConfig(aConfig().with({ DATABASE_URL: appUrl }).build())
      .withLogDestination(destination)
      .build();
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/healthz" });

    const lines = destination.entries().filter((entry) => entry["route"] === "/healthz");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      request_id: response.headers["x-request-id"],
      method: "GET",
      route: "/healthz",
      status: 200,
    });
    expect(typeof lines[0]?.["duration_ms"]).toBe("number");
  });

  it("overridden dependency probes replace the Prisma probe", async () => {
    const app = await aTestApp()
      .withConfig(aConfig().with({ DATABASE_URL: appUrl }).build())
      .withDependencyProbes([new FakeDependencyProbe("postgres", "failing")])
      .build();
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/readyz" });

    expect(response.statusCode).toBe(503);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(body.error.details?.map((detail) => detail.field)).toEqual(["postgres"]);
  });
});
