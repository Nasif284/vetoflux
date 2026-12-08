import { RequestMethod, type INestApplication } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, ModulesContainer, Reflector } from "@nestjs/core";
import { ALLOW_UNVERIFIED_KEY } from "../decorators/allow-unverified.decorator.ts";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator.ts";
import { WORKSPACE_ACTION_KEY } from "../decorators/require-workspace-action.decorator.ts";
import { WORKSPACE_AUTHORIZER, type WorkspaceAuthorizer } from "./workspace-access.guard.ts";

// The metadata keys Nest's @Controller and @Get/@Post/... write (PATH_METADATA, METHOD_METADATA
// in @nestjs/common/constants, which the package does not export).
const PATH_METADATA = "path";
const METHOD_METADATA = "method";

type Handler = Parameters<Reflector["get"]>[1];

interface Route {
  method: string;
  path: string;
  isPublic: boolean;
  allowsUnverified: boolean;
  action: string | undefined;
}

/**
 * Refuses to start (throws) when a route's access rules are broken, so the mistake fails the
 * deploy instead of a customer request. Call after `app.init()`.
 * See docs/specs/s4-foundation.md §4.8.
 */
export function checkRoutePolicy(app: INestApplication): void {
  const authorizer = app.get<WorkspaceAuthorizer>(WORKSPACE_AUTHORIZER);
  const knownActions = new Set(authorizer.knownActions());
  const problems = listRoutes(app).flatMap((route) =>
    findProblems(route, knownActions).map((problem) => `${route.method} ${route.path}: ${problem}`),
  );
  if (problems.length > 0) {
    throw new Error(`Route policy check failed:\n- ${problems.join("\n- ")}`);
  }
}

function findProblems(route: Route, knownActions: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const isWorkspaceRoute = pathParameterNames(route.path).includes("ws");
  if (isWorkspaceRoute && route.action === undefined) {
    problems.push("a {ws} route needs @RequireWorkspaceAction");
  }
  if (isWorkspaceRoute && route.isPublic) {
    problems.push("a {ws} route cannot be @Public");
  }
  if (!isWorkspaceRoute && route.action !== undefined) {
    problems.push("@RequireWorkspaceAction has no effect on a route without {ws}");
  }
  if (route.isPublic && route.allowsUnverified) {
    problems.push("@AllowUnverified has no effect on a @Public route");
  }
  // Security: workspace work needs a verified email, so no workspace route may let them in.
  if (route.allowsUnverified && route.action !== undefined) {
    problems.push("a @RequireWorkspaceAction route cannot be @AllowUnverified");
  }
  if (route.action !== undefined && !knownActions.has(route.action)) {
    problems.push(`unknown action "${route.action}"`);
  }
  problems.push(...workspaceParameterProblems(route.path));
  return problems;
}

// Security: the workspace guard checks only a parameter named exactly :ws. Any other name for a
// workspace ID would be authenticated but never tenant-checked, so it is refused here.
function workspaceParameterProblems(path: string): string[] {
  const segments = path.split("/");
  return segments.flatMap((segment, index) => {
    const match = /^:(\w+)(\?)?/.exec(segment);
    const name = match?.[1];
    if (name === undefined) {
      return [];
    }
    if (name === "ws") {
      return match?.[2] === undefined
        ? []
        : ["the :ws parameter must not be optional (the route would run without a workspace)"];
    }
    const looksLikeWorkspace = segments[index - 1] === "workspaces" || /^ws|workspace/i.test(name);
    return looksLikeWorkspace
      ? [
          `parameter :${name} looks like a workspace ID; name it :ws so the workspace guard checks it`,
        ]
      : [];
  });
}

function listRoutes(app: INestApplication): Route[] {
  const reflector = new Reflector();
  const scanner = new MetadataScanner();
  const discovery = new DiscoveryService(app.get(ModulesContainer));

  return discovery.getControllers().flatMap(({ metatype }) => {
    if (typeof metatype !== "function") {
      return [];
    }
    const prototype: unknown = metatype.prototype;
    if (typeof prototype !== "object" || prototype === null) {
      return [];
    }
    const controllerPaths = toPaths(reflector.get<unknown>(PATH_METADATA, metatype));

    return scanner.getAllMethodNames(prototype).flatMap((name) => {
      const handler: unknown = Reflect.get(prototype, name);
      if (typeof handler !== "function") {
        return [];
      }
      const requestMethod = reflector.get<unknown>(METHOD_METADATA, handler);
      const methodPaths = reflector.get<unknown>(PATH_METADATA, handler);
      // A method without route metadata is a plain helper, not a route.
      if (typeof requestMethod !== "number" || methodPaths === undefined) {
        return [];
      }
      const targets: Handler[] = [handler, metatype];
      const isPublic = reflector.getAllAndOverride<unknown>(IS_PUBLIC_KEY, targets) === true;
      const allowsUnverified =
        reflector.getAllAndOverride<unknown>(ALLOW_UNVERIFIED_KEY, targets) === true;
      const action = reflector.getAllAndOverride<unknown>(WORKSPACE_ACTION_KEY, targets);

      return controllerPaths.flatMap((controllerPath) =>
        toPaths(methodPaths).map((methodPath) => ({
          method: RequestMethod[requestMethod] ?? String(requestMethod),
          path: joinPath(controllerPath, methodPath),
          isPublic,
          allowsUnverified,
          action: typeof action === "string" ? action : undefined,
        })),
      );
    });
  });
}

function toPaths(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.filter((path): path is string => typeof path === "string");
  }
  return ["/"];
}

function joinPath(controllerPath: string, methodPath: string): string {
  const segments = [...controllerPath.split("/"), ...methodPath.split("/")];
  return `/${segments.filter((segment) => segment !== "").join("/")}`;
}

// ":ws", ":ws?" and ":ws(regex)" all name the parameter "ws".
function pathParameterNames(path: string): string[] {
  return path
    .split("/")
    .map((segment) => /^:(\w+)/.exec(segment)?.[1])
    .filter((name): name is string => name !== undefined);
}
