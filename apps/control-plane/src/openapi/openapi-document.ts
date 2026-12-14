import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from "@nestjs/swagger";
import { REFRESH_COOKIE_NAME } from "../modules/identity/interface/http/cookies/refresh-token.cookie.ts";

/**
 * Describes every S4 route as an OpenAPI 3.1 document, from the controllers of an initialised app.
 * Build time only: the running API never serves it (docs/specs/s4-openapi.md §3).
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const description = new DocumentBuilder()
    .setTitle("Vetoflux control plane API")
    .setVersion("1")
    .setOpenAPIVersion("3.1.0")
    .addBearerAuth()
    .addCookieAuth(REFRESH_COOKIE_NAME)
    .build();
  return SwaggerModule.createDocument(app, description);
}

/**
 * The document as committed in `openapi.json`: keys sorted at every level and a final newline,
 * so the file changes only when the API does.
 */
export function renderOpenApiJson(document: OpenAPIObject): string {
  return `${JSON.stringify(sortKeys(document), null, 2)}\n`;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, sortKeys(item)]),
    );
  }
  return value;
}
