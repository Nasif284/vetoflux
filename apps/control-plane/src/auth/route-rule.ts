import type { Reflector } from "@nestjs/core";
import type { WorkspaceAction } from "../modules/identity/index.ts";

// Metadata keys set by the auth decorators.
export const PUBLIC_KEY = "vf:auth:public";
export const SIGNED_IN_KEY = "vf:auth:signed-in";
export const REQUIRED_ACTION_KEY = "vf:auth:required-action";

/**
 * The auth rule of one route, read from its decorators.
 * - `none`: no auth decorator. Refused at start-up, and refused again per request.
 * - `conflict`: more than one. Also refused, so nobody has to guess which one wins.
 */
export type RouteRule =
  | { readonly kind: "public" }
  | { readonly kind: "signed-in" }
  | { readonly kind: "workspace"; readonly action: WorkspaceAction }
  | { readonly kind: "none" }
  | { readonly kind: "conflict" };

/** A controller class or one of its methods: whatever Nest's Reflector reads metadata from. */
export type DecoratedTarget = Parameters<Reflector["get"]>[1];

/**
 * Reads the rule from the method and its controller class together. A decorator on the class
 * counts for every method, and a class rule plus a method rule is a conflict, not an override.
 * Used both by the start-up check and by the guards on every request, so the two never differ.
 */
export function readRouteRule(
  reflector: Reflector,
  handler: DecoratedTarget,
  controller: DecoratedTarget,
): RouteRule {
  const targets = [handler, controller];
  const isPublic = targets.some(
    (target) => reflector.get<boolean | undefined>(PUBLIC_KEY, target) === true,
  );
  const isSignedIn = targets.some(
    (target) => reflector.get<boolean | undefined>(SIGNED_IN_KEY, target) === true,
  );
  const actions = targets
    .map((target) => reflector.get<WorkspaceAction | undefined>(REQUIRED_ACTION_KEY, target))
    .filter((action) => action !== undefined);

  const count = Number(isPublic) + Number(isSignedIn) + actions.length;
  if (count === 0) {
    return { kind: "none" };
  }
  if (count > 1) {
    return { kind: "conflict" };
  }
  if (isPublic) {
    return { kind: "public" };
  }
  if (isSignedIn) {
    return { kind: "signed-in" };
  }
  const [action] = actions;
  return action === undefined ? { kind: "none" } : { kind: "workspace", action };
}
