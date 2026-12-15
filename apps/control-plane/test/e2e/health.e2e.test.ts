import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { PRISMA_CLIENT } from "../../src/shared/infrastructure/prisma/prisma.module.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp, type TestAppBuilder } from "../builders/test-app.builder.ts";
import { FakeDependencyProbe } from "../fakes/health/services/fake-dependency-probe.ts";
import { FakeWorkspaceAuthorizer } from "../fakes/shared/services/fake-workspace-authorizer.ts";
import { FAKE_AUTHORIZER_ACTIONS } from "./fixtures/fixtures.controllers.ts";
import { FixturesModule } from "./fixtures/fixtures.module.ts";
import { InFlightGate, slowRouteGate } from "./fixtures/in-flight-gate.ts";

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

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

describe("health and shutdown e2e", () => {
  const { urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const apps: NestFastifyApplication[] = [];

  function builder(): TestAppBuilder {
    return aTestApp().withConfig(
      aConfig().with({ DATABASE_URL: appUrl, READINESS_TIMEOUT_MS: "200" }).build(),
    );
  }

  async function start(configured: TestAppBuilder): Promise<NestFastifyApplication> {
    const app = await configured.build();
    apps.push(app);
    return app;
  }

  async function closeNow(app: NestFastifyApplication): Promise<void> {
    apps.splice(apps.indexOf(app), 1);
    await app.close();
  }

  beforeEach(() => {
    slowRouteGate.current = new InFlightGate();
  });

  afterEach(async () => {
    slowRouteGate.current.release();
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("readyz returns 503 when the probe fails or exceeds the timeout", async () => {
    const hanging = new FakeDependencyProbe("postgres", "hanging");
    const probes = [new FakeDependencyProbe("postgres", "failing"), hanging];

    for (const probe of probes) {
      const app = await start(builder().withDependencyProbes([probe]));

      const response = await app.inject({ method: "GET", url: "/readyz" });

      expect(response.statusCode).toBe(503);
      expect(response.json<ErrorBody>().error.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
    }
    hanging.release();
  });

  it("readyz error body names the failed check but no error text", async () => {
    const app = await start(
      builder().withDependencyProbes([new FakeDependencyProbe("postgres", "failing")]),
    );

    const response = await app.inject({ method: "GET", url: "/readyz" });

    const body = response.json<ErrorBody>();
    expect(body.error.details).toEqual([{ field: "postgres", rule: "unavailable" }]);
    expect(body.error.requestId).toBe(response.headers["x-request-id"]);
    for (const leaked of ["hunter2", "10.0.0.5", "connect failed"]) {
      expect(response.body).not.toContain(leaked);
    }
  });

  describe("shutdown", () => {
    // Fastify's inject bypasses the closing state, so these tests use a real port and fetch.
    async function listen(): Promise<{ app: NestFastifyApplication; baseUrl: string }> {
      const app = await start(
        builder()
          // The route-policy check needs an authorizer that knows every declared action.
          .withAuthorizer(new FakeWorkspaceAuthorizer(FAKE_AUTHORIZER_ACTIONS, []))
          .withModules(FixturesModule),
      );
      await app.listen({ host: "127.0.0.1", port: 0 });
      return { app, baseUrl: await app.getUrl() };
    }

    // Once the server stops listening, a new connection is refused: that counts as "not served".
    async function statusOrRefused(url: string): Promise<number | "refused"> {
      try {
        return (await fetch(url)).status;
      } catch {
        return "refused";
      }
    }

    it("after SIGTERM, readyz returns 503 and new requests get 503", async () => {
      const { app, baseUrl } = await listen();
      expect(await statusOrRefused(`${baseUrl}/readyz`)).toBe(200);
      const inFlight = fetch(`${baseUrl}/api/v1/slow`);
      await slowRouteGate.current.whenEntered();

      const closing = app.close();
      let readyz: number | "refused" = 200;
      await vi.waitFor(async () => {
        readyz = await statusOrRefused(`${baseUrl}/readyz`);
        expect(readyz).not.toBe(200);
      });
      const newRequest = await statusOrRefused(`${baseUrl}/api/v1/public/ping`);

      // Either 503 on a reused connection or a refused connection means no new work is taken.
      expect([503, "refused"]).toContain(readyz);
      expect([503, "refused"]).toContain(newRequest);

      slowRouteGate.current.release();
      await inFlight;
      await closing;
      apps.splice(apps.indexOf(app), 1);
    });

    it("in-flight requests finish during shutdown", async () => {
      const { app, baseUrl } = await listen();
      const inFlight = fetch(`${baseUrl}/api/v1/slow`);
      await slowRouteGate.current.whenEntered();

      const closing = app.close();
      let closed = false;
      void closing.then(() => {
        closed = true;
      });
      await vi.waitFor(async () => {
        expect(await statusOrRefused(`${baseUrl}/readyz`)).not.toBe(200);
      });
      expect(closed).toBe(false);

      slowRouteGate.current.release();
      const response = await inFlight;

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ finished: true });
      await closing;
      apps.splice(apps.indexOf(app), 1);
    });
  });

  it("Prisma disconnects on shutdown", async () => {
    const app = await start(builder());
    const disconnect = vi.spyOn(app.get<PrismaClient>(PRISMA_CLIENT), "$disconnect");

    await closeNow(app);

    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("healthz and readyz return 200 when Postgres is up", async () => {
    const app = await start(builder());

    const live = await app.inject({ method: "GET", url: "/healthz" });
    const ready = await app.inject({ method: "GET", url: "/readyz" });

    expect(live.statusCode).toBe(200);
    expect(live.json()).toEqual({ status: "ok" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ status: "ready", checks: { postgres: "ok" } });
  });
});
