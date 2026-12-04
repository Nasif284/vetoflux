import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { DomainError } from "@vetoflux/errors";
import type { FastifyRequest } from "fastify";
import type { AuthorizeWorkspaceAction } from "../modules/identity/index.ts";
import { AUTHORIZE_WORKSPACE_ACTION } from "./auth.tokens.ts";
import { findSignedInUser, rememberWorkspaceAccess } from "./request-auth.ts";
import { readRouteRule } from "./route-rule.ts";

// The public workspace ID: `ws_` + a lowercase UUID (api.md "IDs carry a readable prefix").
const WORKSPACE_ID = /^ws_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * The second global guard, after AccessTokenGuard. For @RequireAction() routes, checks that the
 * signed-in user's role in the `:ws` workspace allows the action. The role is read on every
 * request (spec Q13), so a role change applies at once.
 */
@Injectable()
export class WorkspaceRoleGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #authorize: AuthorizeWorkspaceAction;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(AUTHORIZE_WORKSPACE_ACTION) authorize: AuthorizeWorkspaceAction,
  ) {
    this.#reflector = reflector;
    this.#authorize = authorize;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = readRouteRule(this.#reflector, context.getHandler(), context.getClass());
    if (rule.kind !== "workspace") {
      return true;
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const user = findSignedInUser(request);
    if (user === undefined) {
      // AccessTokenGuard always runs first and sets the user. Without it, refuse.
      throw new DomainError(
        "VF_INTERNAL_ERROR",
        "workspace route reached without a signed-in user",
      );
    }

    // A malformed ID gets the same 403 as a workspace the user is not in, so the answer says
    // nothing about which workspaces exist. It never reaches the database.
    const workspaceId = parseWorkspaceId(request.params);
    if (workspaceId === null) {
      throw new DomainError("VF_FORBIDDEN", "not allowed in this workspace");
    }

    const { role } = await this.#authorize.execute({
      userId: user.userId,
      workspaceId,
      action: rule.action,
    });
    rememberWorkspaceAccess(request, { userId: user.userId, workspaceId, role });
    return true;
  }
}

function parseWorkspaceId(params: unknown): string | null {
  if (typeof params !== "object" || params === null || !("ws" in params)) {
    return null;
  }
  const raw = params.ws;
  if (typeof raw !== "string") {
    return null;
  }
  return WORKSPACE_ID.exec(raw)?.[1] ?? null;
}
