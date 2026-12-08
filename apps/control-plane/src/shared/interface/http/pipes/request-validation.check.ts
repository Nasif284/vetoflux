import { RequestMethod, type INestApplication } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, ModulesContainer, Reflector } from "@nestjs/core";
import { VALIDATED_ARGUMENTS_KEY } from "../decorators/valid-body.decorator.ts";

// Keys Nest writes for routes and their arguments (@nestjs/common/constants, not exported), and
// the RouteParamtypes values of @Body and @Query.
const PATH_METADATA = "path";
const METHOD_METADATA = "method";
const ROUTE_ARGS_METADATA = "__routeArguments__";
const BODY = 3;
const QUERY = 4;

/**
 * Refuses to start (throws) when a route reads the body or query with plain `@Body()` or
 * `@Query()`: without emitDecoratorMetadata nothing would validate them. Call after `app.init()`.
 */
export function checkRequestValidation(app: INestApplication): void {
  const reflector = new Reflector();
  const scanner = new MetadataScanner();
  const discovery = new DiscoveryService(app.get(ModulesContainer));
  const problems: string[] = [];

  for (const { metatype } of discovery.getControllers()) {
    if (typeof metatype !== "function") {
      continue;
    }
    const prototype: unknown = metatype.prototype;
    if (typeof prototype !== "object" || prototype === null) {
      continue;
    }
    const controllerPath = firstPath(reflector.get<unknown>(PATH_METADATA, metatype));
    for (const name of scanner.getAllMethodNames(prototype)) {
      const handler: unknown = Reflect.get(prototype, name);
      if (typeof handler !== "function") {
        continue;
      }
      const requestMethod = reflector.get<unknown>(METHOD_METADATA, handler);
      if (typeof requestMethod !== "number") {
        continue;
      }
      const unvalidated = unvalidatedArguments(metatype, name);
      if (unvalidated.length > 0) {
        const methodPath = firstPath(reflector.get<unknown>(PATH_METADATA, handler));
        const route = `${RequestMethod[requestMethod] ?? String(requestMethod)} ${joinPath(controllerPath, methodPath)}`;
        problems.push(`${route}: ${unvalidated.join(", ")} without @ValidBody/@ValidQuery`);
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(`Request validation check failed:\n- ${problems.join("\n- ")}`);
  }
}

function unvalidatedArguments(controller: object, method: string): string[] {
  const args: unknown = Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, method);
  const validated: unknown = Reflect.getMetadata(VALIDATED_ARGUMENTS_KEY, controller, method);
  const validatedIndexes = new Set(Array.isArray(validated) ? validated : []);
  if (typeof args !== "object" || args === null) {
    return [];
  }
  return Object.entries(args).flatMap(([key, value]) => {
    const type = Number(key.split(":")[0]);
    const index: unknown =
      typeof value === "object" && value !== null ? Reflect.get(value, "index") : undefined;
    if ((type !== BODY && type !== QUERY) || validatedIndexes.has(index)) {
      return [];
    }
    return [`argument ${String(index)} reads the ${type === BODY ? "body" : "query"}`];
  });
}

function firstPath(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0];
  }
  return "/";
}

function joinPath(controllerPath: string, methodPath: string): string {
  const segments = [...controllerPath.split("/"), ...methodPath.split("/")];
  return `/${segments.filter((segment) => segment !== "").join("/")}`;
}
