import { RequestMethod } from "@nestjs/common";
import {
  DiscoveryService,
  MetadataScanner,
  ModulesContainer,
  NestFactory,
  Reflector,
} from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, inject, it, vi } from "vitest";
import { AppModule } from "../../src/app.module.ts";
import { IS_PUBLIC_KEY } from "../../src/shared/interface/http/decorators/public.decorator.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp, type TestAppBuilder } from "../builders/test-app.builder.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { FakeRequestAuthenticator } from "../fakes/shared/services/fake-request-authenticator.ts";
import { FakeWorkspaceAuthorizer } from "../fakes/shared/services/fake-workspace-authorizer.ts";
import { ThrowingRequestAuthenticator } from "../fakes/shared/services/throwing-request-authenticator.ts";
import { ThrowingWorkspaceAuthorizer } from "../fakes/shared/services/throwing-workspace-authorizer.ts";
import { FAKE_AUTHORIZER_ACTIONS, FIXTURE_ACTION } from "./fixtures/fixtures.controllers.ts";
import { FixturesModule } from "./fixtures/fixtures.module.ts";
import {
  FailingProviderModule,
  PublicWorkspaceModule,
  UnknownActionModule,
  UnvalidatedInputModule,
  WorkspaceRouteWithoutActionModule,
} from "./fixtures/policy-violation.modules.ts";

type InjectResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

const GOOD_TOKEN = "good-token";
const USER_ID = "user-1";
const WORKSPACE_UUID = "0193a5b2-7c4e-7d1f-9a2b-3c4d5e6f7a8b";
const WORKSPACE_ID = `ws_${WORKSPACE_UUID}`;
const DASHBOARD_ORIGIN = "http://localhost:5173";
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VALID_ACCOUNT = { name: "Ada", password: "correct-horse-battery" };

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

const SECURITY_HEADER_NAMES = [
  "x-content-type-options",
  "referrer-policy",
  "cache-control",
  "content-security-policy",
  "cross-origin-resource-policy",
  "strict-transport-security",
];

function bearer(token = GOOD_TOKEN): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

/** Checks the api.md error shape and returns the body. */
function expectApiError(
  response: InjectResponse,
  expected: { status: number; code: string; withDetails?: boolean },
): ErrorBody {
  expect(response.statusCode).toBe(expected.status);
  const body = response.json<ErrorBody>();
  const keys = ["code", "ruleId", "requestId", "retryable"];
  if (expected.withDetails === true) {
    keys.push("details");
  }
  expect(Object.keys(body).sort()).toEqual(["error", "message", "statusCode"]);
  expect(body.statusCode).toBe(expected.status);
  expect(Object.keys(body.error).sort()).toEqual(keys.sort());
  expect(body.error.code).toBe(expected.code);
  expect(body.error.requestId).toBe(response.headers["x-request-id"]);
  return body;
}

// Reads the controllers' route metadata the way Nest declares it, so the list needs no server.
function listPublicRoutes(app: NestFastifyApplication): string[] {
  const reflector = new Reflector();
  const scanner = new MetadataScanner();
  const discovery = new DiscoveryService(app.get(ModulesContainer));

  const routes = discovery.getControllers().flatMap(({ metatype }) => {
    if (typeof metatype !== "function") {
      return [];
    }
    const prototype = metatype.prototype as object;
    const controllerPath = reflector.get<string>("path", metatype);
    return scanner.getAllMethodNames(prototype).flatMap((name) => {
      const handler = Reflect.get(prototype, name) as () => unknown;
      const method = reflector.get<number | undefined>("method", handler);
      const methodPath = reflector.get<string | undefined>("path", handler);
      if (method === undefined || methodPath === undefined) {
        return [];
      }
      const isPublic =
        reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [handler, metatype]) ===
        true;
      if (!isPublic) {
        return [];
      }
      const segments = [controllerPath, methodPath].join("/").split("/").filter(Boolean);
      return [`${String(RequestMethod[method])} /${segments.join("/")}`];
    });
  });
  return routes.sort();
}

describe("foundation e2e", () => {
  const { urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const apps: NestFastifyApplication[] = [];

  function grants(): FakeWorkspaceAuthorizer {
    return new FakeWorkspaceAuthorizer(FAKE_AUTHORIZER_ACTIONS, [
      { userId: USER_ID, workspaceId: WORKSPACE_UUID, action: FIXTURE_ACTION },
    ]);
  }

  function builder(): TestAppBuilder {
    return aTestApp()
      .withConfig(aConfig().with({ DATABASE_URL: appUrl }).build())
      .withAuthenticator(new FakeRequestAuthenticator(new Map([[GOOD_TOKEN, USER_ID]])))
      .withAuthorizer(grants());
  }

  async function start(configured: TestAppBuilder): Promise<NestFastifyApplication> {
    const app = await configured.build();
    apps.push(app);
    return app;
  }

  function startWithFixtures(): Promise<NestFastifyApplication> {
    return start(builder().withModules(FixturesModule));
  }

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe("errors and validation", () => {
    it("unknown error returns 500 VF_INTERNAL with a generic message and no stack", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/failures/plain-error" });

      const body = expectApiError(response, { status: 500, code: "VF_INTERNAL" });
      expect(body.message).toBe("Internal error");
      expect(body.error.retryable).toBe(false);
      for (const leaked of ["hunter2", "10.0.0.5", "secret.ts", "Error:", "    at "]) {
        expect(response.body).not.toContain(leaked);
      }
    });

    it("a domain error code without http_status maps to 500, not 200", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/failures/no-http-status" });

      expectApiError(response, { status: 500, code: "VF_INTERNAL" });
    });

    it("malformed JSON returns 400 VF_VALIDATION_FAILED in the api.md shape", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: { ...bearer(), "content-type": "application/json" },
        payload: '{"name": ',
      });

      expectApiError(response, { status: 400, code: "VF_VALIDATION_FAILED" });
    });

    it("a body over the limit returns 413 VF_PAYLOAD_TOO_LARGE", async () => {
      const app = await start(
        builder()
          .withConfig(aConfig().with({ DATABASE_URL: appUrl, BODY_LIMIT_BYTES: "1024" }).build())
          .withModules(FixturesModule),
      );

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: bearer(),
        payload: { name: "a".repeat(2048), password: VALID_ACCOUNT.password },
      });

      expectApiError(response, { status: 413, code: "VF_PAYLOAD_TOO_LARGE" });
    });

    it("a non-JSON content type returns 400 VF_VALIDATION_FAILED", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: { ...bearer(), "content-type": "text/plain" },
        payload: "name=Ada",
      });

      expectApiError(response, { status: 400, code: "VF_VALIDATION_FAILED" });
    });

    it("a form-encoded body is refused with 400 VF_VALIDATION_FAILED", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: { ...bearer(), "content-type": "application/x-www-form-urlencoded" },
        payload: "name=Ada&password=correct-horse-battery&isAdmin=true",
      });

      expectApiError(response, { status: 400, code: "VF_VALIDATION_FAILED" });
    });

    it("a multipart body is refused with 400 VF_VALIDATION_FAILED", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: { ...bearer(), "content-type": "multipart/form-data; boundary=x" },
        payload: '--x\r\nContent-Disposition: form-data; name="name"\r\n\r\nAda\r\n--x--\r\n',
      });

      expectApiError(response, { status: 400, code: "VF_VALIDATION_FAILED" });
    });

    it("a malformed URL returns 400 in the api.md shape with headers and no echoed path", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/%zz-marker" });

      expectApiError(response, { status: 400, code: "VF_VALIDATION_FAILED" });
      expect(response.body).not.toContain("zz-marker");
      for (const name of SECURITY_HEADER_NAMES) {
        expect(response.headers[name], name).toBeDefined();
      }
    });

    it("an over-long path parameter returns 404 in the api.md shape with no echoed path", async () => {
      const app = await startWithFixtures();
      const longId = `ws_${"a".repeat(150)}`;

      const response = await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${longId}/things`,
        headers: bearer(),
      });

      expectApiError(response, { status: 404, code: "VF_NOT_FOUND" });
      expect(response.body).not.toContain("aaaaaaaaaa");
      for (const name of SECURITY_HEADER_NAMES) {
        expect(response.headers[name], name).toBeDefined();
      }
    });

    it("an unknown route returns 404 VF_NOT_FOUND in the api.md shape", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/does-not-exist" });

      const body = expectApiError(response, { status: 404, code: "VF_NOT_FOUND" });
      expect(body.message).not.toContain("does-not-exist");
    });

    it("an unknown body field returns 400 with details naming the field", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: bearer(),
        payload: { ...VALID_ACCOUNT, isAdmin: true },
      });

      const body = expectApiError(response, {
        status: 400,
        code: "VF_VALIDATION_FAILED",
        withDetails: true,
      });
      expect(body.error.details?.map((detail) => detail.field)).toEqual(["isAdmin"]);
    });

    it("a validation error never contains the submitted value", async () => {
      const app = await startWithFixtures();
      const submittedPassword = "pw-9731";

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: bearer(),
        payload: { name: "Ada", password: submittedPassword },
      });

      const body = expectApiError(response, {
        status: 400,
        code: "VF_VALIDATION_FAILED",
        withDetails: true,
      });
      expect(body.error.details).toEqual([{ field: "password", rule: "minLength" }]);
      expect(response.body).not.toContain(submittedPassword);
    });

    it("a __proto__ key in the body is rejected", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/accounts",
        headers: { ...bearer(), "content-type": "application/json" },
        payload: `{"name":"Ada","password":"correct-horse-battery","__proto__":{"isAdmin":true}}`,
      });

      expectApiError(response, { status: 400, code: "VF_VALIDATION_FAILED" });
    });

    it("every error response has requestId equal to the x-request-id header", async () => {
      const app = await startWithFixtures();
      const requests = [
        { method: "GET", url: "/api/v1/me/ping" },
        { method: "GET", url: "/api/v1/does-not-exist" },
        { method: "GET", url: "/api/v1/failures/plain-error" },
        { method: "GET", url: "/api/v1/failures/domain-error" },
        { method: "POST", url: "/api/v1/accounts", headers: bearer(), payload: {} },
        {
          method: "POST",
          url: "/api/v1/accounts",
          headers: { ...bearer(), "content-type": "application/json" },
          payload: "{",
        },
        {
          method: "GET",
          url: `/api/v1/workspaces/${WORKSPACE_ID}/things`,
          headers: bearer("unknown-token"),
        },
      ] as const;

      for (const request of requests) {
        const response = await app.inject(request);

        expect(response.statusCode).toBeGreaterThanOrEqual(400);
        const body = response.json<ErrorBody>();
        expect(response.headers["x-request-id"]).toMatch(UUID_V7);
        expect(body.error.requestId).toBe(response.headers["x-request-id"]);
      }
    });

    it("a known domain error returns its catalog status and retryable flag", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/failures/domain-error" });

      const body = expectApiError(response, { status: 503, code: "VF_DEPENDENCY_UNAVAILABLE" });
      expect(body.error.retryable).toBe(true);
      expect(body.message).toBe("Try again shortly");
    });
  });

  describe("guards", () => {
    it("a route without @Public and without a token returns 401 VF_UNAUTHENTICATED", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/me/ping" });

      expectApiError(response, { status: 401, code: "VF_UNAUTHENTICATED" });
    });

    it("a malformed Authorization header (Basic, empty Bearer) returns 401", async () => {
      const app = await startWithFixtures();
      const headers = ["Basic dXNlcjpwYXNz", "Bearer ", "Bearer", GOOD_TOKEN];

      for (const authorization of headers) {
        const response = await app.inject({
          method: "GET",
          url: "/api/v1/me/ping",
          headers: { authorization },
        });

        expectApiError(response, { status: 401, code: "VF_UNAUTHENTICATED" });
      }
    });

    it("with the default deny-all authenticator, a valid-looking token returns 401", async () => {
      const app = await start(
        aTestApp()
          .withConfig(aConfig().with({ DATABASE_URL: appUrl }).build())
          // Knows the fixture action so the app starts; the authenticator stays deny-all.
          .withAuthorizer(grants())
          .withModules(FixturesModule),
      );

      const response = await app.inject({
        method: "GET",
        url: "/api/v1/me/ping",
        headers: bearer("an-otherwise-valid-token"),
      });

      expectApiError(response, { status: 401, code: "VF_UNAUTHENTICATED" });
    });

    it("an authenticator that throws a plain Error results in 401, not 500 or success", async () => {
      const app = await start(
        builder().withAuthenticator(new ThrowingRequestAuthenticator()).withModules(FixturesModule),
      );

      const response = await app.inject({
        method: "GET",
        url: "/api/v1/me/ping",
        headers: bearer(),
      });

      expectApiError(response, { status: 401, code: "VF_UNAUTHENTICATED" });
      expect(response.body).not.toContain("hunter2");
    });

    it("a workspace route without @RequireWorkspaceAction returns 403", async () => {
      // createApp would refuse such a route, so wire AppModule directly to prove the guard denies.
      const logger = createLogger({
        service: "control-plane",
        level: "error",
        destination: new CapturedLogDestination(),
      });
      const app = await NestFactory.create<NestFastifyApplication>(
        AppModule.forRoot(aConfig().with({ DATABASE_URL: appUrl }).build(), logger, {
          authenticator: new FakeRequestAuthenticator(new Map([[GOOD_TOKEN, USER_ID]])),
          authorizer: grants(),
          extraModules: [WorkspaceRouteWithoutActionModule],
        }),
        new FastifyAdapter(),
      );
      app.useLogger(false);
      apps.push(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      const response = await app.inject({
        method: "GET",
        url: `/workspaces/${WORKSPACE_ID}/orphans`,
        headers: bearer(),
      });

      expect(response.statusCode).toBe(403);
      expect(response.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
    });

    it("the app refuses to start when a workspace route has no action", async () => {
      await expect(
        builder().withModules(WorkspaceRouteWithoutActionModule).build(),
      ).rejects.toThrow(/@RequireWorkspaceAction/);
    });

    it("a provider that fails at startup is logged through the configured logger, not the console", async () => {
      const log = new CapturedLogDestination();
      const console: string[] = [];
      const capture = (chunk: unknown): boolean => {
        console.push(String(chunk));
        return true;
      };
      const stdout = vi.spyOn(process.stdout, "write").mockImplementation(capture);
      const stderr = vi.spyOn(process.stderr, "write").mockImplementation(capture);
      try {
        await expect(
          builder().withLogDestination(log).withModules(FailingProviderModule).build(),
        ).rejects.toThrow(/factory failed/);
      } finally {
        stdout.mockRestore();
        stderr.mockRestore();
      }

      expect(console.join("")).not.toContain("factory failed");
      expect(log.lines().join("\n")).toContain("factory failed");
    });

    it("the app refuses to start when an action name is unknown", async () => {
      await expect(builder().withModules(UnknownActionModule).build()).rejects.toThrow(
        /unknown action "mystery.destroy-everything"/,
      );
    });

    it("the app refuses to start when a route reads the body or query without @ValidBody or @ValidQuery", async () => {
      await expect(builder().withModules(UnvalidatedInputModule).build()).rejects.toThrow(
        /POST \/unvalidated\/body[\s\S]*GET \/unvalidated\/query/,
      );
    });

    it("the app refuses to start when a route is @Public and workspace-scoped", async () => {
      await expect(builder().withModules(PublicWorkspaceModule).build()).rejects.toThrow(
        /cannot be @Public/,
      );
    });

    it("an authorizer that throws results in 403", async () => {
      const app = await start(
        builder()
          .withAuthorizer(new ThrowingWorkspaceAuthorizer(FAKE_AUTHORIZER_ACTIONS))
          .withModules(FixturesModule),
      );

      const response = await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${WORKSPACE_ID}/things`,
        headers: bearer(),
      });

      expectApiError(response, { status: 403, code: "VF_FORBIDDEN" });
      expect(response.body).not.toContain("hunter2");
    });

    it("a bad ws_ id returns 404 VF_NOT_FOUND", async () => {
      const app = await startWithFixtures();
      const badIds = ["not-a-workspace", WORKSPACE_UUID, `ws_${WORKSPACE_UUID.toUpperCase()}`];

      for (const badId of badIds) {
        const response = await app.inject({
          method: "GET",
          url: `/api/v1/workspaces/${badId}/things`,
          headers: bearer(),
        });

        expectApiError(response, { status: 404, code: "VF_NOT_FOUND" });
      }
    });

    it("a workspace route allows a granted user and denies another workspace", async () => {
      const app = await startWithFixtures();
      const otherWorkspace = "ws_0193a5b2-7c4e-7d1f-9a2b-000000000000";

      const granted = await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${WORKSPACE_ID}/things`,
        headers: bearer(),
      });
      const denied = await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${otherWorkspace}/things`,
        headers: bearer(),
      });

      expect(granted.statusCode).toBe(200);
      expectApiError(denied, { status: 403, code: "VF_FORBIDDEN" });
    });

    it("the public routes are exactly health plus the spec's sign-in routes", async () => {
      const app = await start(builder());

      // Security: a new @Public route fails here until it is added on purpose (s4-sign-in §3.6).
      expect(listPublicRoutes(app)).toEqual([
        "GET /auth/google/callback",
        "GET /auth/google/start",
        "GET /healthz",
        "GET /readyz",
        "POST /auth/login",
        "POST /auth/logout",
        "POST /auth/refresh",
        "POST /auth/signup/complete",
        "POST /auth/signup/start",
      ]);
    });

    it("a @Public route works without a token", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/public/ping" });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ pong: true });
    });
  });

  describe("logging, headers and CORS", () => {
    it("no log line contains the URL query, Authorization, Cookie or the request body", async () => {
      const destination = new CapturedLogDestination();
      const leakCandidates = [
        "secret-query-value",
        "secret-token-value",
        "secret-cookie-value",
        "secret-body-password",
      ];
      const app = await start(
        builder()
          .withAuthenticator(
            new FakeRequestAuthenticator(new Map([[leakCandidates[1] ?? "", USER_ID]])),
          )
          .withLogDestination(destination)
          .withModules(FixturesModule),
      );
      const headers = {
        authorization: `Bearer ${leakCandidates[1] ?? ""}`,
        cookie: `sid=${leakCandidates[2] ?? ""}`,
      };
      const query = `?code=${leakCandidates[0] ?? ""}`;
      const password = leakCandidates[3] ?? "";

      await app.inject({
        method: "POST",
        url: `/api/v1/accounts${query}`,
        headers,
        payload: { name: "Ada", password },
      });
      await app.inject({
        method: "POST",
        url: `/api/v1/accounts${query}`,
        headers,
        payload: { name: "Ada", password, unexpected: true },
      });
      await app.inject({ method: "GET", url: `/api/v1/failures/plain-error${query}`, headers });
      await app.inject({ method: "GET", url: `/api/v1/does-not-exist${query}`, headers });

      const lines = destination.lines();
      expect(lines.length).toBeGreaterThan(0);
      for (const candidate of leakCandidates) {
        expect(lines.filter((line) => line.includes(candidate))).toEqual([]);
      }
    });

    it("the request log line has request_id, method, route pattern, status and duration_ms", async () => {
      const destination = new CapturedLogDestination();
      const app = await start(
        builder().withLogDestination(destination).withModules(FixturesModule),
      );

      const response = await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${WORKSPACE_ID}/things`,
        headers: bearer(),
      });

      const line = destination
        .entries()
        .find((entry) => entry["route"] === "/api/v1/workspaces/:ws/things");
      expect(line).toMatchObject({
        request_id: response.headers["x-request-id"],
        method: "GET",
        route: "/api/v1/workspaces/:ws/things",
        status: 200,
      });
      expect(typeof line?.["duration_ms"]).toBe("number");
      expect(JSON.stringify(line)).not.toContain(WORKSPACE_UUID);
    });

    it("Nest's own error log of an unknown error goes through redaction", async () => {
      const destination = new CapturedLogDestination();
      const app = await start(
        builder().withLogDestination(destination).withModules(FixturesModule),
      );

      const response = await app.inject({ method: "GET", url: "/api/v1/failures/leaky-error" });

      expect(response.statusCode).toBe(500);
      const errorLines = destination.entries().filter((entry) => entry["level"] === 50);
      expect(errorLines).toHaveLength(1);
      expect(errorLines[0]?.["request_id"]).toBe(response.headers["x-request-id"]);
      expect(JSON.stringify(errorLines[0])).toContain("[redacted]");
      expect(
        destination.lines().filter((line) => line.includes("leaked-access-token-value")),
      ).toEqual([]);
    });

    it("an inbound x-request-id is ignored and a new UUIDv7 is returned", async () => {
      const destination = new CapturedLogDestination();
      const app = await start(
        builder().withLogDestination(destination).withModules(FixturesModule),
      );

      const response = await app.inject({
        method: "GET",
        url: "/api/v1/public/ping",
        headers: { "x-request-id": "attacker-chosen-id" },
      });

      expect(response.headers["x-request-id"]).toMatch(UUID_V7);
      expect(destination.lines().filter((line) => line.includes("attacker-chosen-id"))).toEqual([]);
    });

    it("security headers are present on 200, 401, 404 and 500 responses", async () => {
      const app = await startWithFixtures();
      const cases = [
        { url: "/api/v1/public/ping", status: 200 },
        { url: "/api/v1/me/ping", status: 401 },
        { url: "/api/v1/does-not-exist", status: 404 },
        { url: "/api/v1/failures/plain-error", status: 500 },
      ];

      for (const { url, status } of cases) {
        const response = await app.inject({ method: "GET", url });

        expect(response.statusCode).toBe(status);
        for (const name of SECURITY_HEADER_NAMES) {
          expect(response.headers[name], `${name} on ${String(status)}`).toBeDefined();
        }
        expect(response.headers["cache-control"]).toBe("no-store");
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
      }
    });

    it("x-powered-by is absent", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({ method: "GET", url: "/api/v1/public/ping" });

      expect(response.headers["x-powered-by"]).toBeUndefined();
    });

    it("CORS preflight from another origin gets no Access-Control-Allow-Origin", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "OPTIONS",
        url: "/api/v1/me/ping",
        headers: { origin: "https://evil.example", "access-control-request-method": "GET" },
      });

      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("CORS preflight from the dashboard origin allows credentials", async () => {
      const app = await startWithFixtures();

      const response = await app.inject({
        method: "OPTIONS",
        url: "/api/v1/me/ping",
        headers: {
          origin: DASHBOARD_ORIGIN,
          "access-control-request-method": "GET",
          "access-control-request-headers": "authorization",
        },
      });

      expect(response.headers["access-control-allow-origin"]).toBe(DASHBOARD_ORIGIN);
      expect(response.headers["access-control-allow-credentials"]).toBe("true");
    });
  });
  describe("trusted proxies", () => {
    function clientInfo(
      app: NestFastifyApplication,
      remoteAddress: string,
    ): Promise<InjectResponse> {
      return app.inject({
        method: "GET",
        url: "/api/v1/client",
        remoteAddress,
        headers: { "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" },
      });
    }

    it("forwarded headers from a peer outside TRUSTED_PROXY_CIDRS are ignored", async () => {
      const app = await start(
        builder()
          .withConfig(
            aConfig().with({ DATABASE_URL: appUrl, TRUSTED_PROXY_CIDRS: "10.0.0.0/8" }).build(),
          )
          .withModules(FixturesModule),
      );

      const response = await clientInfo(app, "192.168.1.5");

      expect(response.json()).toEqual({ ip: "192.168.1.5", protocol: "http" });
    });

    it("with TRUSTED_PROXY_CIDRS none, forwarded headers are ignored from any peer", async () => {
      const app = await startWithFixtures();

      const response = await clientInfo(app, "10.1.2.3");

      expect(response.json()).toEqual({ ip: "10.1.2.3", protocol: "http" });
    });

    it("forwarded headers from a peer inside TRUSTED_PROXY_CIDRS give the client address", async () => {
      const app = await start(
        builder()
          .withConfig(
            aConfig().with({ DATABASE_URL: appUrl, TRUSTED_PROXY_CIDRS: "10.0.0.0/8" }).build(),
          )
          .withModules(FixturesModule),
      );

      const response = await clientInfo(app, "10.1.2.3");

      expect(response.json()).toEqual({ ip: "203.0.113.9", protocol: "https" });
    });
  });
});
