import { readFileSync } from "node:fs";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { OpenAPIObject } from "@nestjs/swagger";
import { ERROR_CODES } from "@vetoflux/errors";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOpenApiDocument, renderOpenApiJson } from "../../src/openapi/openapi-document.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import {
  HTTP_METHODS,
  OPERATION_CONTRACTS,
  type IOperationContract,
} from "./fixtures/openapi-contracts.ts";

const TREE_LINE = /^(?<indent>.*?)(?:├── |└── )(?<path>\S+) \((?<methods>[^)]+)\)$/;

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

function operationOf(document: OpenAPIObject, contract: IOperationContract) {
  const operation = document.paths[contract.path.replaceAll(/:(\w+)/g, "{$1}")]?.[contract.method];
  if (operation === undefined) {
    throw new Error(`not documented: ${contract.method.toUpperCase()} ${contract.path}`);
  }
  return operation;
}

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

function nameAsCompared(name: string, place: string): string {
  return place === "header" ? name.toLowerCase() : name;
}

describe("OpenAPI document", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await aTestApp().build();
  });

  afterAll(async () => {
    await app.close();
  });

  it("is the committed openapi.json (run generate:openapi after changing a route)", () => {
    const committed = readFileSync(new URL("../../openapi.json", import.meta.url), "utf8");

    expect(renderOpenApiJson(buildOpenApiDocument(app))).toBe(committed);
  });

  it("documents every registered route, and only real routes", () => {
    const registered = registeredRoutes(app);

    expect(registered).toContain("POST /api/v1/auth/login");
    expect(documentedRoutes(app)).toEqual(registered);
  });

  it("has a contract row for every documented operation", () => {
    const contracted = OPERATION_CONTRACTS.map(
      (contract) => `${contract.method.toUpperCase()} ${contract.path}`,
    ).sort();

    expect(documentedRoutes(app)).toEqual(contracted);
  });

  describe.each(OPERATION_CONTRACTS)("$method $path", (contract) => {
    it("documents its request body", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);

      expect(jsonSchemaRef(contentOf(operation.requestBody))).toBe(contract.body);
    });

    it("documents its path, query and header parameters", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const namesIn = (place: string): string[] =>
        (operation.parameters ?? [])
          .filter((parameter) => "in" in parameter && parameter.in === place)
          .map((parameter) => ("name" in parameter ? nameAsCompared(parameter.name, place) : ""))
          .sort();
      const pathNames = [...contract.path.matchAll(/:(\w+)/g)].map((match) => match[1]).sort();

      expect(namesIn("path")).toEqual(pathNames);
      expect(namesIn("query")).toEqual([...(contract.query ?? [])].sort());
      expect(namesIn("header")).toEqual([...(contract.headers ?? [])].sort());
      const untyped = (operation.parameters ?? []).filter(
        (parameter) =>
          !("schema" in parameter) ||
          typeof parameter.schema !== "object" ||
          !("type" in parameter.schema || "$ref" in parameter.schema),
      );
      expect(untyped).toEqual([]);
    });

    it("documents its success response", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const success = operation.responses[String(contract.success.status)];

      expect(success).toBeDefined();
      expect(jsonSchemaRef(contentOf(success))).toBe(contract.success.schema);
      for (const other of contract.otherResponses ?? []) {
        expect(jsonSchemaRef(contentOf(operation.responses[String(other.status)]))).toBe(
          other.schema,
        );
      }
    });

    it("documents exactly the error codes it can return, with the error body", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const expected = [...contract.errors, "VF_INTERNAL" as const];
      const statuses = [...new Set(expected.map((code) => String(ERROR_CODES[code].httpStatus)))];
      const otherStatuses = (contract.otherResponses ?? []).map((other) => String(other.status));

      expect(
        Object.keys(operation.responses)
          .filter((status) => Number(status) >= 400 && !otherStatuses.includes(status))
          .sort(),
      ).toEqual(statuses.sort());
      for (const code of expected) {
        const response = operation.responses[String(ERROR_CODES[code].httpStatus)];
        expect(jsonSchemaRef(contentOf(response))).toBe("ErrorResponse");
        expect(descriptionOf(response)).toContain(code);
      }
    });

    it("documents how the caller authenticates", () => {
      const operation = operationOf(buildOpenApiDocument(app), contract);
      const schemes = (operation.security ?? []).flatMap((requirement) => Object.keys(requirement));

      expect(schemes).toEqual(contract.auth === "none" ? [] : [contract.auth]);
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

  it("documents an error detail's line and column as optional integers from 1", () => {
    const schema = buildOpenApiDocument(app).components?.schemas?.["ErrorDetailResponse"];

    expect(schema).toMatchObject({
      properties: {
        line: { type: "integer", minimum: 1 },
        column: { type: "integer", minimum: 1 },
      },
    });
    expect(schema !== undefined && "required" in schema ? schema.required : []).toStrictEqual([
      "field",
      "rule",
    ]);
  });

  it.each(["/docs", "/docs-json", "/api", "/api-json", "/openapi.json", "/api/v1/openapi.json"])(
    "serves no OpenAPI document or Swagger UI at %s",
    async (url) => {
      const response = await app.inject({ method: "GET", url });

      expect(response.statusCode).toBe(404);
    },
  );
});
