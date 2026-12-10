import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { OpenAPIObject } from "@nestjs/swagger";
import { ERROR_CODES, type ErrorCode } from "@vetoflux/errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "../../src/openapi-document.ts";
import { aTestApp } from "../builders/test-app.builder.ts";

const TREE_LINE = /^(?<indent>.*?)(?:├── |└── )(?<path>\S+) \((?<methods>[^)]+)\)$/;
const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

/** What a client may rely on for one route; the document must say exactly this. */
interface OperationContract {
  method: HttpMethod;
  path: string;
  body?: string;
  query?: readonly string[];
  success: { status: number; schema?: string };
  errors: readonly ErrorCode[];
  refreshCookie?: true;
}

const IDENTITY_CONTRACTS: readonly OperationContract[] = [
  {
    method: "post",
    path: "/api/v1/auth/signup/start",
    body: "StartSignUpRequest",
    success: { status: 202 },
    errors: ["VF_VALIDATION_FAILED", "VF_PAYLOAD_TOO_LARGE", "VF_RATE_LIMITED"],
  },
  {
    method: "post",
    path: "/api/v1/auth/signup/complete",
    body: "CompleteSignUpRequest",
    success: { status: 201, schema: "SessionResponse" },
    errors: ["VF_VALIDATION_FAILED", "VF_TOKEN_INVALID", "VF_PAYLOAD_TOO_LARGE", "VF_CONFLICT"],
  },
  {
    method: "post",
    path: "/api/v1/auth/login",
    body: "SignInRequest",
    success: { status: 200, schema: "SessionResponse" },
    errors: [
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_INVALID_CREDENTIALS",
      "VF_ACCOUNT_LOCKED",
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/refresh",
    success: { status: 200, schema: "SessionResponse" },
    errors: ["VF_UNAUTHENTICATED", "VF_REFRESH_REUSED", "VF_FORBIDDEN"],
    refreshCookie: true,
  },
  {
    method: "post",
    path: "/api/v1/auth/logout",
    success: { status: 204 },
    errors: ["VF_UNAUTHENTICATED", "VF_FORBIDDEN"],
    refreshCookie: true,
  },
  {
    method: "get",
    path: "/api/v1/auth/google/start",
    query: ["return_to"],
    success: { status: 302 },
    errors: ["VF_VALIDATION_FAILED"],
  },
  {
    method: "get",
    path: "/api/v1/auth/google/callback",
    query: [
      "authuser",
      "code",
      "error",
      "error_description",
      "error_uri",
      "hd",
      "iss",
      "prompt",
      "scope",
      "state",
    ],
    success: { status: 302 },
    errors: [],
  },
];

function refName(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || !("$ref" in value)) {
    return undefined;
  }
  return typeof value.$ref === "string" ? value.$ref.split("/").at(-1) : undefined;
}

function jsonSchemaRef(content: unknown): string | undefined {
  if (typeof content !== "object" || content === null || !("application/json" in content)) {
    return undefined;
  }
  const media = content["application/json"];
  return typeof media === "object" && media !== null && "schema" in media
    ? refName(media.schema)
    : undefined;
}

function contentOf(value: unknown): unknown {
  return typeof value === "object" && value !== null && "content" in value
    ? value.content
    : undefined;
}

function descriptionOf(value: unknown): string {
  return typeof value === "object" && value !== null && "description" in value
    ? String(value.description)
    : "";
}

function operationOf(document: OpenAPIObject, contract: OperationContract) {
  const operation = document.paths[contract.path.replaceAll(/:(\w+)/g, "{$1}")]?.[contract.method];
  if (operation === undefined) {
    throw new Error(`not documented: ${contract.method.toUpperCase()} ${contract.path}`);
  }
  return operation;
}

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

  describe.each(IDENTITY_CONTRACTS)("$method $path", (contract) => {
    it("documents its request body and query parameters", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const queryNames = (operation.parameters ?? [])
        .filter((parameter) => "in" in parameter && parameter.in === "query")
        .map((parameter) => ("name" in parameter ? parameter.name : ""))
        .sort();

      expect(jsonSchemaRef(contentOf(operation.requestBody))).toBe(contract.body);
      expect(queryNames).toEqual(contract.query ?? []);
    });

    it("documents its success response", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const success = operation.responses[String(contract.success.status)];

      expect(success).toBeDefined();
      expect(jsonSchemaRef(contentOf(success))).toBe(contract.success.schema);
    });

    it("documents exactly the error codes it can return, with the error body", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const expected = [...contract.errors, "VF_INTERNAL" as const];
      const statuses = [...new Set(expected.map((code) => String(ERROR_CODES[code].httpStatus)))];

      expect(
        Object.keys(operation.responses)
          .filter((status) => Number(status) >= 400)
          .sort(),
      ).toEqual(statuses.sort());
      for (const code of expected) {
        const response = operation.responses[String(ERROR_CODES[code].httpStatus)];
        expect(jsonSchemaRef(contentOf(response))).toBe("ErrorResponse");
        expect(descriptionOf(response)).toContain(code);
      }
    });

    it("documents the refresh cookie only where the route reads it", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const usesCookie = (operation.security ?? []).some((requirement) => "cookie" in requirement);

      expect(usesCookie).toBe(contract.refreshCookie === true);
    });
  });

  it("gives every documented schema property a type", () => {
    const schemas = buildOpenApiDocument(app).components?.schemas ?? {};
    const untyped = Object.entries(schemas).flatMap(([name, schema]) =>
      Object.entries("properties" in schema ? (schema.properties ?? {}) : {})
        .filter(([, property]) =>
          ["type", "$ref", "allOf", "oneOf", "anyOf", "enum"].every((key) => !(key in property)),
        )
        .map(([property]) => `${name}.${property}`),
    );

    expect(Object.keys(schemas)).not.toHaveLength(0);
    expect(untyped).toEqual([]);
  });

  it.each(["/docs", "/docs-json", "/api", "/api-json", "/openapi.json", "/api/v1/openapi.json"])(
    "serves no OpenAPI document or Swagger UI at %s",
    async (url) => {
      const response = await app.inject({ method: "GET", url });

      expect(response.statusCode).toBe(404);
    },
  );
});
