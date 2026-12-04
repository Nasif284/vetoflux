import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { DiscoveryService, Reflector } from "@nestjs/core";
import { readRouteRule, type DecoratedTarget } from "./route-rule.ts";

/**
 * Runs once at start-up and stops the app if any controller method has no auth rule, more
 * than one, or a rule that does not fit its path. A forgotten decorator then fails the boot
 * instead of opening an endpoint (spec §4.7).
 *
 * Every method of a controller is checked, not only the ones with a route decorator: Nest
 * keeps its route markers internal, and controllers have no other methods (helpers are plain
 * functions outside the class).
 */
@Injectable()
export class RouteAuthCheck implements OnModuleInit {
  readonly #discovery: DiscoveryService;
  readonly #reflector: Reflector;

  constructor(
    @Inject(DiscoveryService) discovery: DiscoveryService,
    @Inject(Reflector) reflector: Reflector,
  ) {
    this.#discovery = discovery;
    this.#reflector = reflector;
  }

  onModuleInit(): void {
    const problems: string[] = [];
    for (const wrapper of this.#discovery.getControllers()) {
      const controller = wrapper.metatype;
      if (typeof controller === "function") {
        problems.push(...findProblems(this.#reflector, controller));
      }
    }
    if (problems.length > 0) {
      throw new Error(`Routes without a valid auth rule:\n- ${problems.join("\n- ")}`);
    }
  }
}

function findProblems(
  reflector: Reflector,
  controller: DecoratedTarget & { name: string },
): string[] {
  const problems: string[] = [];
  // `prototype` is typed `any` by TypeScript's Function type; narrow it before use.
  const prototype: unknown = controller.prototype;
  if (typeof prototype !== "object" || prototype === null) {
    return [`${controller.name}: not a controller class`];
  }
  for (const [name, handler] of controllerMethods(prototype)) {
    const where = `${controller.name}.${name}`;
    const rule = readRouteRule(reflector, handler, controller);
    const hasWsParam = pathSegments(reflector, controller, handler).includes(":ws");

    if (rule.kind === "none") {
      problems.push(`${where}: add @Public(), @SignedIn() or @RequireAction()`);
    } else if (rule.kind === "conflict") {
      problems.push(`${where}: has more than one of @Public(), @SignedIn(), @RequireAction()`);
    } else if (hasWsParam && rule.kind !== "workspace") {
      problems.push(`${where}: a route with :ws needs @RequireAction()`);
    } else if (!hasWsParam && rule.kind === "workspace") {
      problems.push(`${where}: @RequireAction() needs a :ws path parameter`);
    }
  }
  return problems;
}

/** Methods along the prototype chain (a route could be inherited from a base class). */
function controllerMethods(prototype: object): Map<string, DecoratedTarget> {
  const methods = new Map<string, DecoratedTarget>();
  let current: object | null = prototype;
  while (current !== null && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) {
      const value: unknown = Object.getOwnPropertyDescriptor(current, name)?.value;
      if (name !== "constructor" && typeof value === "function" && !methods.has(name)) {
        methods.set(name, value);
      }
    }
    current = Object.getPrototypeOf(current) as object | null;
  }
  return methods;
}

/**
 * The path segments of the controller and the method together. "path" is the key Nest's
 * @Controller() and @Get()/@Post() store the path under; the step 24 tests fail if that changes.
 */
function pathSegments(
  reflector: Reflector,
  controller: DecoratedTarget,
  handler: DecoratedTarget,
): string[] {
  const paths = [controller, handler].flatMap((target) => {
    const path = reflector.get<string | string[] | undefined>("path", target);
    return path === undefined ? [] : Array.isArray(path) ? path : [path];
  });
  return paths.flatMap((path) => path.split("/"));
}
