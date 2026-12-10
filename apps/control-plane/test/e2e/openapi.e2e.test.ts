import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "../../src/openapi-document.ts";
import { aTestApp } from "../builders/test-app.builder.ts";

const TREE_LINE = /^(?<indent>.*?)(?:├── |└── )(?<path>\S+) \((?<methods>[^)]+)\)$/;
const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;

// Read from Fastify, not from Nest's metadata, so the check does not trust the code it checks.
function registeredRoutes(app: NestFastifyApplication): string[] {
  const tree = app.getHttpAdapter().getInstance().printRoutes({ commonPrefix: false });
  const parents: string[] = [];
  const routes: string[] = [];
  for (const line of tree.split("\n")) {
    const groups = TREE_LINE.exec(line)?.groups;
    if (groups?.["indent"] === undefined || groups["path"] === undefined) {
      continue;
    }
    parents.length = groups["indent"].length / 4;
    parents.push(groups["path"]);
    const path = parents.join("");
    // "*" is the CORS preflight catch-all; HEAD is added by Fastify for every GET.
    if (path === "*") {
      continue;
    }
    for (const method of (groups["methods"] ?? "").split(", ")) {
      if (method !== "HEAD") {
        routes.push(`${method} ${path}`);
      }
    }
  }
  return routes.sort();
}

function documentedRoutes(app: NestFastifyApplication): string[] {
  const document = buildOpenApiDocument(app);
  return Object.entries(document.paths)
    .flatMap(([path, item]) =>
      HTTP_METHODS.filter((method) => item[method] !== undefined).map(
        (method) => `${method.toUpperCase()} ${path.replaceAll(/\{(\w+)\}/g, ":$1")}`,
      ),
    )
    .sort();
}

describe("OpenAPI document", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await aTestApp().build();
  });

  afterAll(async () => {
    await app.close();
  });

  it("documents every registered route, and only real routes", () => {
    const registered = registeredRoutes(app);

    expect(registered).toContain("POST /api/v1/auth/login");
    expect(documentedRoutes(app)).toEqual(registered);
  });

  it.each(["/docs", "/docs-json", "/api", "/api-json", "/openapi.json", "/api/v1/openapi.json"])(
    "serves no OpenAPI document or Swagger UI at %s",
    async (url) => {
      const response = await app.inject({ method: "GET", url });

      expect(response.statusCode).toBe(404);
    },
  );
});
